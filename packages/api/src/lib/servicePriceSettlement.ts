import { TRPCError } from "@trpc/server";
import { calculateCommissionNaira, getPlatformConfig, type Prisma, type PrismaClient } from "@ultra/db";

/**
 * The only place Home Services commission is accrued.
 *
 * Every route to a billed final price (customer confirmation, automatic
 * confirmation after the window, admin dispute resolution) goes through
 * these functions, so the financial invariant lives in one spot:
 *
 *   commissionBilled becomes true only in the same database transaction
 *   that records the confirmed amount, increments the provider balance and
 *   writes the unique ledger entry.
 *
 * Each function re-checks the expected state inside the write itself
 * (updateMany with a state-bearing WHERE), so two racing callers cannot both
 * bill: the loser sees count === 0 and gets a CONFLICT.
 */

export type SettlementSource = "CUSTOMER" | "AUTO" | "ADMIN";

export interface AdminResolution {
  adminUserId: string;
  supportTicketId: string;
  resolutionNote: string;
}

export type ServiceFrequency = "WEEKLY" | "FORTNIGHTLY" | "MONTHLY" | "QUARTERLY";

/** A request can only be settled while the job is genuinely still open. */
const SETTLEABLE_REQUEST_STATUSES = ["ACCEPTED", "IN_PROGRESS"] as const;

export function nextServiceDate(date: Date, frequency: ServiceFrequency) {
  const next = new Date(date);
  if (frequency === "WEEKLY") next.setUTCDate(next.getUTCDate() + 7);
  else if (frequency === "FORTNIGHTLY") next.setUTCDate(next.getUTCDate() + 14);
  else {
    // Clamp month-end visits (e.g. 31 January) to the last valid day of
    // the target month rather than allowing JS Date to overflow into March.
    const day = next.getUTCDate();
    const months = frequency === "MONTHLY" ? 1 : 3;
    next.setUTCDate(1);
    next.setUTCMonth(next.getUTCMonth() + months);
    const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
    next.setUTCDate(Math.min(day, lastDay));
  }
  return next;
}

const SETTLED_PRICE_STATUSES = ["CONFIRMED", "AUTO_CONFIRMED", "RESOLVED_BY_ADMIN"];

/** Already settled by someone else (or a racing call): a conflict, not a missing precondition. */
function alreadySettled(finalPriceStatus: string, commissionBilled: boolean) {
  return commissionBilled || SETTLED_PRICE_STATUSES.includes(finalPriceStatus);
}

function expectedStatus(source: SettlementSource) {
  return source === "ADMIN" ? ("DISPUTED" as const) : ("PENDING_CUSTOMER" as const);
}

function requireAdmin(source: SettlementSource, admin?: AdminResolution): AdminResolution | undefined {
  if (source === "ADMIN" && !admin) throw new Error("Admin settlement requires the resolving admin and support ticket.");
  return admin;
}

function stateFields(source: SettlementSource, price: bigint, now: Date, actorUserId: string | undefined, admin: AdminResolution | undefined) {
  if (source === "CUSTOMER") {
    return { finalPriceStatus: "CONFIRMED" as const, finalPriceConfirmedNaira: price, finalPriceConfirmedAt: now, finalPriceConfirmedByCustomerId: actorUserId ?? null };
  }
  if (source === "AUTO") {
    return { finalPriceStatus: "AUTO_CONFIRMED" as const, finalPriceConfirmedNaira: price, finalPriceConfirmedAt: now };
  }
  return { finalPriceStatus: "RESOLVED_BY_ADMIN" as const, finalPriceResolvedNaira: price, finalPriceResolvedAt: now, finalPriceResolvedByAdminId: admin!.adminUserId };
}

async function resolveTicketAndAudit(
  tx: Prisma.TransactionClient,
  admin: AdminResolution,
  target: { type: "ServiceRequest" | "ServiceOccurrence"; id: string },
  outcome: "SET_PRICE" | "NO_CHARGE",
  finalPriceNaira: bigint,
  commission: bigint,
) {
  await tx.supportTicket.update({ where: { id: admin.supportTicketId }, data: { status: "RESOLVED", resolutionNote: admin.resolutionNote, resolvedAt: new Date() } });
  await tx.adminAuditLog.create({
    data: {
      actorUserId: admin.adminUserId,
      action: "HOME_SERVICE_FINAL_PRICE_DISPUTE_RESOLVED",
      targetType: target.type,
      targetId: target.id,
      metadata: { supportTicketId: admin.supportTicketId, outcome, finalPriceNaira: finalPriceNaira.toString(), commissionNaira: commission.toString(), resolutionNote: admin.resolutionNote },
    },
  });
}

/**
 * Advance a recurring agreement after a visit is settled. Only an ACTIVE
 * agreement is touched: a customer who cancelled the agreement while a visit
 * price was pending must not see it quietly reactivated.
 */
async function advanceAgreement(tx: Prisma.TransactionClient, agreementId: string, scheduledAt: Date, frequency: ServiceFrequency, endAt: Date | null) {
  const next = nextServiceDate(scheduledAt, frequency);
  const expired = !!endAt && next.getTime() > endAt.getTime();
  await tx.recurringAgreement.updateMany({ where: { id: agreementId, status: "ACTIVE" }, data: { nextServiceAt: next, status: expired ? "COMPLETED" : "ACTIVE" } });
}

export interface SettleRequestInput {
  requestId: string;
  source: SettlementSource;
  /** The confirming customer (CUSTOMER source). */
  actorUserId?: string;
  admin?: AdminResolution;
  /** Admin-decided amount (ADMIN source). Customer and automatic settlement use the provider's proposal. */
  priceNaira?: bigint;
}

export async function settleRequestPrice(db: PrismaClient, input: SettleRequestInput) {
  const admin = requireAdmin(input.source, input.admin);
  const expected = expectedStatus(input.source);
  const request = await db.serviceRequest.findUnique({ where: { id: input.requestId } });
  if (!request) throw new TRPCError({ code: "NOT_FOUND" });
  if (input.source === "CUSTOMER" && request.customerId !== input.actorUserId) throw new TRPCError({ code: "FORBIDDEN" });
  if (alreadySettled(request.finalPriceStatus, request.commissionBilled)) throw new TRPCError({ code: "CONFLICT", message: "This price has already been settled." });
  const price = input.source === "ADMIN" ? input.priceNaira : request.finalPriceProposedNaira;
  if (request.finalPriceStatus !== expected || !price || request.commissionBilled) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: input.source === "ADMIN" ? "The service request is not awaiting resolution through this support ticket." : "There is no pending final price to confirm.",
    });
  }
  const config = await getPlatformConfig(db);
  const commission = calculateCommissionNaira(price, config.commissionRateBps);
  const now = new Date();
  const updated = await db.$transaction(async (tx) => {
    const changed = await tx.serviceRequest.updateMany({
      where: {
        id: request.id,
        finalPriceStatus: expected,
        commissionBilled: false,
        status: { in: [...SETTLEABLE_REQUEST_STATUSES] },
        ...(input.source === "CUSTOMER" ? { customerId: input.actorUserId } : {}),
      },
      data: { ...stateFields(input.source, price, now, input.actorUserId, admin), agreedPriceNaira: price, status: "COMPLETED", commissionNaira: commission, commissionBilled: true },
    });
    if (!changed.count) throw new TRPCError({ code: "CONFLICT", message: input.source === "ADMIN" ? "The disputed request changed during resolution." : "The final price changed. Refresh before confirming." });
    await tx.providerProfile.update({ where: { id: request.providerProfileId }, data: { commissionOwedNaira: { increment: commission } } });
    await tx.paymentTransaction.create({ data: { providerProfileId: request.providerProfileId, type: "COMMISSION", status: "SUCCESS", amountNaira: commission, provider: "internal_ledger", providerRef: `ultra_commission_${request.id}`, serviceRequestId: request.id } });
    if (admin) await resolveTicketAndAudit(tx, admin, { type: "ServiceRequest", id: request.id }, "SET_PRICE", price, commission);
    return tx.serviceRequest.findUniqueOrThrow({ where: { id: request.id } });
  });
  return { request: updated, price, commission, providerProfileId: request.providerProfileId, customerId: request.customerId, category: request.category };
}

/** Admin outcome for a dispute where the job was not done or no charge is due: no commission, job closed. */
export async function closeRequestWithoutCharge(db: PrismaClient, input: { requestId: string; admin: AdminResolution }) {
  const request = await db.serviceRequest.findUnique({ where: { id: input.requestId } });
  if (!request || request.finalPriceStatus !== "DISPUTED" || request.commissionBilled) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "The service request is not awaiting resolution through this support ticket." });
  }
  const now = new Date();
  return db.$transaction(async (tx) => {
    const changed = await tx.serviceRequest.updateMany({
      where: { id: request.id, finalPriceStatus: "DISPUTED", commissionBilled: false, status: { in: [...SETTLEABLE_REQUEST_STATUSES] } },
      data: { finalPriceStatus: "RESOLVED_BY_ADMIN", finalPriceResolvedNaira: 0n, finalPriceResolvedAt: now, finalPriceResolvedByAdminId: input.admin.adminUserId, status: "CANCELLED" },
    });
    if (!changed.count) throw new TRPCError({ code: "CONFLICT", message: "The disputed request changed during resolution." });
    await resolveTicketAndAudit(tx, input.admin, { type: "ServiceRequest", id: request.id }, "NO_CHARGE", 0n, 0n);
    return tx.serviceRequest.findUniqueOrThrow({ where: { id: request.id } });
  });
}

export interface SettleOccurrenceInput {
  occurrenceId: string;
  source: SettlementSource;
  actorUserId?: string;
  admin?: AdminResolution;
  priceNaira?: bigint;
}

export async function settleOccurrencePrice(db: PrismaClient, input: SettleOccurrenceInput) {
  const admin = requireAdmin(input.source, input.admin);
  const expected = expectedStatus(input.source);
  const occurrence = await db.serviceOccurrence.findUnique({ where: { id: input.occurrenceId }, include: { agreement: true } });
  if (!occurrence) throw new TRPCError({ code: "NOT_FOUND" });
  if (input.source === "CUSTOMER" && occurrence.agreement.customerId !== input.actorUserId) throw new TRPCError({ code: "FORBIDDEN" });
  if (alreadySettled(occurrence.finalPriceStatus, occurrence.commissionBilled)) throw new TRPCError({ code: "CONFLICT", message: "This price has already been settled." });
  const price = input.source === "ADMIN" ? input.priceNaira : occurrence.finalPriceProposedNaira;
  if (occurrence.finalPriceStatus !== expected || !price || occurrence.commissionBilled) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: input.source === "ADMIN" ? "The recurring visit is not awaiting resolution through this support ticket." : "There is no pending visit price to confirm.",
    });
  }
  const config = await getPlatformConfig(db);
  const commission = calculateCommissionNaira(price, config.commissionRateBps);
  const now = new Date();
  const agreement = occurrence.agreement;
  const updated = await db.$transaction(async (tx) => {
    const changed = await tx.serviceOccurrence.updateMany({
      where: { id: occurrence.id, finalPriceStatus: expected, commissionBilled: false, status: "IN_PROGRESS" },
      data: { ...stateFields(input.source, price, now, input.actorUserId, admin), status: "COMPLETED", finalPriceNaira: price, commissionNaira: commission, commissionBilled: true, completedAt: now },
    });
    if (!changed.count) throw new TRPCError({ code: "CONFLICT", message: input.source === "ADMIN" ? "The disputed visit changed during resolution." : "The visit price changed. Refresh and try again." });
    await tx.providerProfile.update({ where: { id: agreement.providerProfileId }, data: { commissionOwedNaira: { increment: commission } } });
    await tx.paymentTransaction.create({ data: { providerProfileId: agreement.providerProfileId, type: "COMMISSION", status: "SUCCESS", amountNaira: commission, provider: "internal_ledger", providerRef: `ultra_occurrence_${occurrence.id}`, serviceOccurrenceId: occurrence.id } });
    await advanceAgreement(tx, agreement.id, occurrence.scheduledAt, agreement.frequency, agreement.endAt);
    if (admin) await resolveTicketAndAudit(tx, admin, { type: "ServiceOccurrence", id: occurrence.id }, "SET_PRICE", price, commission);
    return tx.serviceOccurrence.findUniqueOrThrow({ where: { id: occurrence.id } });
  });
  return { occurrence: updated, price, commission, providerProfileId: agreement.providerProfileId, customerId: agreement.customerId, requestId: agreement.requestId };
}

export async function closeOccurrenceWithoutCharge(db: PrismaClient, input: { occurrenceId: string; admin: AdminResolution }) {
  const occurrence = await db.serviceOccurrence.findUnique({ where: { id: input.occurrenceId }, include: { agreement: true } });
  if (!occurrence || occurrence.finalPriceStatus !== "DISPUTED" || occurrence.commissionBilled) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "The recurring visit is not awaiting resolution through this support ticket." });
  }
  const now = new Date();
  const agreement = occurrence.agreement;
  return db.$transaction(async (tx) => {
    const changed = await tx.serviceOccurrence.updateMany({
      where: { id: occurrence.id, finalPriceStatus: "DISPUTED", commissionBilled: false, status: "IN_PROGRESS" },
      data: { finalPriceStatus: "RESOLVED_BY_ADMIN", finalPriceResolvedNaira: 0n, finalPriceResolvedAt: now, finalPriceResolvedByAdminId: input.admin.adminUserId, status: "CANCELLED" },
    });
    if (!changed.count) throw new TRPCError({ code: "CONFLICT", message: "The disputed visit changed during resolution." });
    await advanceAgreement(tx, agreement.id, occurrence.scheduledAt, agreement.frequency, agreement.endAt);
    await resolveTicketAndAudit(tx, input.admin, { type: "ServiceOccurrence", id: occurrence.id }, "NO_CHARGE", 0n, 0n);
    return tx.serviceOccurrence.findUniqueOrThrow({ where: { id: occurrence.id } });
  });
}

import { SERVICE_PRICE_AUTO_CONFIRM_AFTER_MS, SERVICE_PRICE_REMINDER_AFTER_MS, formatAutoConfirmDeadline, type PrismaClient } from "@ultra/db";
import { notify } from "./notify";
import { settleOccurrencePrice, settleRequestPrice } from "./servicePriceSettlement";

/**
 * Follow-up for final prices the customer has not answered.
 *
 * Run on a schedule (hourly is plenty; see docs/OPERATIONS.md). For each
 * provider-submitted price still waiting on the customer:
 *   - after 48 hours: remind the customer once;
 *   - after 7 days: confirm it automatically, through the same settlement
 *     path as a customer confirmation, and tell both sides.
 * A customer who confirms or disputes first always wins: the settlement
 * re-checks state inside its own write, so a race ends in a skipped item,
 * never a double bill.
 */

export interface FollowUpFailure {
  kind: "request" | "occurrence";
  id: string;
  message: string;
}

export interface FollowUpResult {
  autoConfirmed: number;
  reminded: number;
  skipped: number;
  errors: FollowUpFailure[];
}

const BATCH_SIZE = 100;

function money(value: bigint | null | undefined) {
  return `₦${Number(value ?? 0n).toLocaleString("en-NG")}`;
}

function isLostRace(error: unknown) {
  const code = (error as { code?: string } | null)?.code;
  return code === "CONFLICT" || code === "PRECONDITION_FAILED";
}

export async function processPendingServicePrices(db: PrismaClient, now: Date = new Date()): Promise<FollowUpResult> {
  const result: FollowUpResult = { autoConfirmed: 0, reminded: 0, skipped: 0, errors: [] };
  const autoCutoff = new Date(now.getTime() - SERVICE_PRICE_AUTO_CONFIRM_AFTER_MS);
  const reminderCutoff = new Date(now.getTime() - SERVICE_PRICE_REMINDER_AFTER_MS);

  // 1. Automatic confirmation. Oldest first so a backlog clears in order.
  const dueRequests = await db.serviceRequest.findMany({
    where: { finalPriceStatus: "PENDING_CUSTOMER", commissionBilled: false, finalPriceProposedAt: { lte: autoCutoff } },
    orderBy: { finalPriceProposedAt: "asc" },
    take: BATCH_SIZE,
    select: { id: true },
  });
  for (const { id } of dueRequests) {
    try {
      const settled = await settleRequestPrice(db, { requestId: id, source: "AUTO" });
      result.autoConfirmed += 1;
      const provider = await db.providerProfile.findUnique({ where: { id: settled.providerProfileId }, select: { userId: true } });
      await notify(db, { userId: settled.customerId, type: "SERVICE_FINAL_PRICE_AUTO_CONFIRMED", title: "Service price confirmed", body: `You didn't respond within 7 days, so the provider's final price of ${money(settled.price)} was confirmed automatically.`, data: { serviceRequestId: id } });
      if (provider) await notify(db, { userId: provider.userId, type: "SERVICE_FINAL_PRICE_AUTO_CONFIRMED", title: "Final price confirmed automatically", body: `The customer didn't respond within 7 days, so ${money(settled.price)} was confirmed and commission recorded.`, data: { serviceRequestId: id } });
    } catch (error) {
      if (isLostRace(error)) result.skipped += 1;
      else result.errors.push({ kind: "request", id, message: error instanceof Error ? error.message : String(error) });
    }
  }

  const dueOccurrences = await db.serviceOccurrence.findMany({
    where: { finalPriceStatus: "PENDING_CUSTOMER", commissionBilled: false, finalPriceProposedAt: { lte: autoCutoff } },
    orderBy: { finalPriceProposedAt: "asc" },
    take: BATCH_SIZE,
    select: { id: true },
  });
  for (const { id } of dueOccurrences) {
    try {
      const settled = await settleOccurrencePrice(db, { occurrenceId: id, source: "AUTO" });
      result.autoConfirmed += 1;
      const provider = await db.providerProfile.findUnique({ where: { id: settled.providerProfileId }, select: { userId: true } });
      await notify(db, { userId: settled.customerId, type: "SERVICE_FINAL_PRICE_AUTO_CONFIRMED", title: "Service visit price confirmed", body: `You didn't respond within 7 days, so the visit price of ${money(settled.price)} was confirmed automatically.`, data: { serviceRequestId: settled.requestId, occurrenceId: id } });
      if (provider) await notify(db, { userId: provider.userId, type: "SERVICE_FINAL_PRICE_AUTO_CONFIRMED", title: "Visit price confirmed automatically", body: `The customer didn't respond within 7 days, so ${money(settled.price)} was confirmed and commission recorded.`, data: { serviceRequestId: settled.requestId, occurrenceId: id } });
    } catch (error) {
      if (isLostRace(error)) result.skipped += 1;
      else result.errors.push({ kind: "occurrence", id, message: error instanceof Error ? error.message : String(error) });
    }
  }

  // 2. One reminder per proposal, only for proposals not yet due for
  // automatic confirmation. The reminder is claimed with a conditional write
  // first, so overlapping runs cannot both send it.
  const remindRequests = await db.serviceRequest.findMany({
    where: { finalPriceStatus: "PENDING_CUSTOMER", commissionBilled: false, finalPriceReminderSentAt: null, finalPriceProposedAt: { lte: reminderCutoff, gt: autoCutoff } },
    orderBy: { finalPriceProposedAt: "asc" },
    take: BATCH_SIZE,
    select: { id: true, customerId: true, finalPriceProposedNaira: true, finalPriceProposedAt: true },
  });
  for (const request of remindRequests) {
    try {
      const claimed = await db.serviceRequest.updateMany({ where: { id: request.id, finalPriceStatus: "PENDING_CUSTOMER", finalPriceReminderSentAt: null }, data: { finalPriceReminderSentAt: now } });
      if (!claimed.count) { result.skipped += 1; continue; }
      await notify(db, { userId: request.customerId, type: "SERVICE_FINAL_PRICE_REMINDER", title: "Reminder: confirm your service price", body: `${money(request.finalPriceProposedNaira)} is waiting for your confirmation. If you don't respond it will be confirmed automatically on ${formatAutoConfirmDeadline(request.finalPriceProposedAt!)}. If it's wrong, raise a dispute before then.`, data: { serviceRequestId: request.id } });
      result.reminded += 1;
    } catch (error) {
      result.errors.push({ kind: "request", id: request.id, message: error instanceof Error ? error.message : String(error) });
    }
  }

  const remindOccurrences = await db.serviceOccurrence.findMany({
    where: { finalPriceStatus: "PENDING_CUSTOMER", commissionBilled: false, finalPriceReminderSentAt: null, finalPriceProposedAt: { lte: reminderCutoff, gt: autoCutoff } },
    orderBy: { finalPriceProposedAt: "asc" },
    take: BATCH_SIZE,
    select: { id: true, finalPriceProposedNaira: true, finalPriceProposedAt: true, agreement: { select: { customerId: true, requestId: true } } },
  });
  for (const occurrence of remindOccurrences) {
    try {
      const claimed = await db.serviceOccurrence.updateMany({ where: { id: occurrence.id, finalPriceStatus: "PENDING_CUSTOMER", finalPriceReminderSentAt: null }, data: { finalPriceReminderSentAt: now } });
      if (!claimed.count) { result.skipped += 1; continue; }
      await notify(db, { userId: occurrence.agreement.customerId, type: "SERVICE_FINAL_PRICE_REMINDER", title: "Reminder: confirm your visit price", body: `${money(occurrence.finalPriceProposedNaira)} is waiting for your confirmation. If you don't respond it will be confirmed automatically on ${formatAutoConfirmDeadline(occurrence.finalPriceProposedAt!)}. If it's wrong, raise a dispute before then.`, data: { serviceRequestId: occurrence.agreement.requestId, occurrenceId: occurrence.id } });
      result.reminded += 1;
    } catch (error) {
      result.errors.push({ kind: "occurrence", id: occurrence.id, message: error instanceof Error ? error.message : String(error) });
    }
  }

  return result;
}

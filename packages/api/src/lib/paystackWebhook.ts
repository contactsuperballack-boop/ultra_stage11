import type { PrismaClient } from "@ultra/db";
import type { PaystackVerifyResult } from "./paystack";
import { ABANDONED_EXPIRY_MS, GATEWAY_FAILURE_NOTE, RECONCILE_WINDOW_MS, classifyGatewayStatus, isReopenableFailure } from "./paymentStatus";

// A payment can be claimed while it is pending, or after the gateway reported a failure that a later success may overturn.
// Failures recorded for a mismatch or manual review use different notes and are never reopened.
const CLAIMABLE = [{ status: "PENDING" as const }, { status: "FAILED" as const, note: GATEWAY_FAILURE_NOTE }];

export type PaystackWebhookOutcome =
  | "ignored"
  | "alreadyProcessed"
  | "unknownReference"
  | "rejectedMismatch"
  | "applied"
  | "needsReview";

export type PaystackWebhookEvent = {
  event?: unknown;
  data?: {
    reference?: unknown;
    amount?: unknown;
    currency?: unknown;
  };
};

function referenceOf(event: PaystackWebhookEvent): string | null {
  return typeof event.data?.reference === "string" && event.data.reference.length > 0
    ? event.data.reference
    : null;
}

/**
 * Apply a signed Paystack event to the ledger. The caller MUST verify the
 * webhook signature before invoking this function. Permanent business
 * mismatches are recorded and returned as outcomes; only transient database
 * or provider failures should throw and trigger a retry.
 */
export async function processPaystackEvent(
  db: PrismaClient,
  event: PaystackWebhookEvent
): Promise<PaystackWebhookOutcome> {
  if (!event || typeof event !== "object") return "ignored";
  const reference = referenceOf(event);
  if (!reference) return "ignored";

  if (event.event === "charge.failed") {
    const failed = await db.paymentTransaction.updateMany({
      where: { providerRef: reference, status: "PENDING" },
      data: { status: "FAILED", note: GATEWAY_FAILURE_NOTE },
    });
    if (failed.count === 1) return "applied";
    const existing = await db.paymentTransaction.findUnique({ where: { providerRef: reference }, select: { id: true } });
    return existing ? "alreadyProcessed" : "unknownReference";
  }

  if (event.event !== "charge.success") return "ignored";

  const transaction = await db.paymentTransaction.findUnique({ where: { providerRef: reference } });
  if (!transaction) return "unknownReference";
  const reopening = isReopenableFailure(transaction);
  if (transaction.status !== "PENDING" && !reopening) return "alreadyProcessed";

  const amount = event.data?.amount;
  const currency = event.data?.currency;
  const expectedKobo = transaction.amountNaira * 100n;
  const matches = currency === "NGN" && typeof amount === "number" && Number.isSafeInteger(amount) && amount >= 0 && BigInt(amount) === expectedKobo;
  if (!matches) {
    const note = `Paystack amount/currency mismatch. Expected NGN ${expectedKobo.toString()} kobo; received ${String(currency)} ${String(amount)}.`;
    const rejected = await db.paymentTransaction.updateMany({
      where: { id: transaction.id, OR: CLAIMABLE },
      data: { status: "FAILED", note },
    });
    return rejected.count === 1 ? "rejectedMismatch" : "alreadyProcessed";
  }

  return db.$transaction(async (tx) => {
    // Atomic claim prevents duplicate and concurrent webhook deliveries from
    // mutating an account balance more than once.
    const claimed = await tx.paymentTransaction.updateMany({
      where: { id: transaction.id, OR: CLAIMABLE },
      data: reopening ? { status: "SUCCESS", note: "Payment confirmed after an earlier failure report." } : { status: "SUCCESS" },
    });
    if (claimed.count !== 1) return "alreadyProcessed" as const;

    if (transaction.providerProfileId) {
      const profile = await tx.providerProfile.findUnique({
        where: { id: transaction.providerProfileId },
        select: { id: true },
      });
      if (!profile) {
        await tx.paymentTransaction.update({ where: { id: transaction.id }, data: { note: "Payment succeeded but the provider account could not be found. Manual review required." } });
        return "needsReview" as const;
      }

      if (transaction.type === "SUBSCRIPTION") {
        const expiresAt = new Date();
        expiresAt.setDate(expiresAt.getDate() + 30);
        await tx.providerProfile.update({ where: { id: profile.id }, data: { subscriptionTier: "PREMIUM", subscriptionExpiresAt: expiresAt } });
        return "applied" as const;
      }

      if (transaction.type === "COMMISSION_SETTLEMENT") {
        // Compare-and-update prevents two different concurrent settlements from
        // both applying against the same stale outstanding balance.
        for (let attempt = 0; attempt < 3; attempt += 1) {
          const current = await tx.providerProfile.findUnique({ where: { id: profile.id }, select: { commissionOwedNaira: true } });
          if (!current) break;
          if (current.commissionOwedNaira >= transaction.amountNaira) {
            const reduced = await tx.providerProfile.updateMany({
              where: { id: profile.id, commissionOwedNaira: { gte: transaction.amountNaira } },
              data: { commissionOwedNaira: { decrement: transaction.amountNaira } },
            });
            if (reduced.count === 1) return "applied" as const;
            continue;
          }
          const cleared = await tx.providerProfile.updateMany({
            where: { id: profile.id, commissionOwedNaira: current.commissionOwedNaira },
            data: { commissionOwedNaira: 0n },
          });
          if (cleared.count !== 1) continue;
          const overpaid = transaction.amountNaira - current.commissionOwedNaira;
          await tx.paymentTransaction.update({
            where: { id: transaction.id },
            data: { note: `Commission settlement overpaid by ₦${overpaid.toString()} — manual refund or credit required.` },
          });
          return "needsReview" as const;
        }
        await tx.paymentTransaction.update({
          where: { id: transaction.id },
          data: { note: "Commission balance changed during settlement processing. Manual reconciliation required." },
        });
        return "needsReview" as const;
      }

      await tx.paymentTransaction.update({ where: { id: transaction.id }, data: { note: `Payment succeeded for unsupported provider transaction type ${transaction.type}. Manual review required.` } });
      return "needsReview" as const;
    }

    if (transaction.realtorProfileId) {
      const profile = await tx.realtorProfile.findUnique({ where: { id: transaction.realtorProfileId }, select: { id: true } });
      if (!profile) {
        await tx.paymentTransaction.update({ where: { id: transaction.id }, data: { note: "Payment succeeded but the realtor account could not be found. Manual review required." } });
        return "needsReview" as const;
      }

      if (transaction.type === "SUBSCRIPTION") {
        const expiresAt = new Date();
        expiresAt.setDate(expiresAt.getDate() + 30);
        await tx.realtorProfile.update({ where: { id: profile.id }, data: { subscriptionTier: "PREMIUM", subscriptionExpiresAt: expiresAt } });
        return "applied" as const;
      }
      if (transaction.type === "TOPUP") {
        await tx.realtorProfile.update({ where: { id: profile.id }, data: { creditBalanceNaira: { increment: transaction.amountNaira } } });
        return "applied" as const;
      }

      await tx.paymentTransaction.update({ where: { id: transaction.id }, data: { note: `Payment succeeded for unsupported realtor transaction type ${transaction.type}. Manual review required.` } });
      return "needsReview" as const;
    }

    await tx.paymentTransaction.update({
      where: { id: transaction.id },
      data: { note: "Payment succeeded but no realtor or provider owner is attached. Manual review required." },
    });
    return "needsReview" as const;
  });
}

export type ReconcileResult = {
  checked: number;
  outcomes: PaystackWebhookOutcome[];
  /** Abandoned checkouts closed out after the expiry period (still reopenable by a late success). */
  expired: number;
  errors: { reference: string; message: string }[];
};

/**
 * Verify pending payments older than 15 minutes (and newer than 72 hours) and
 * apply the same ledger rules as the webhook. One failing lookup never stops
 * the batch: it is recorded in `errors` and the next payment is processed.
 * An abandoned checkout is NOT treated as a failure straight away, because the
 * customer may come back and pay; it is closed out only after 24 hours, and
 * even then a later success reopens it.
 */
export async function reconcilePendingPayments(
  db: PrismaClient,
  verify: (reference: string) => Promise<PaystackVerifyResult>,
  now = new Date()
): Promise<ReconcileResult> {
  const cutoff = new Date(now.getTime() - 15 * 60 * 1000);
  const windowStart = new Date(now.getTime() - RECONCILE_WINDOW_MS);
  const pending = await db.paymentTransaction.findMany({
    where: { status: "PENDING", createdAt: { lte: cutoff, gte: windowStart }, provider: "paystack" },
    select: { providerRef: true, createdAt: true },
    orderBy: { createdAt: "asc" },
    take: 100,
  });
  const result: ReconcileResult = { checked: pending.length, outcomes: [], expired: 0, errors: [] };
  for (const row of pending) {
    try {
      const verified = await verify(row.providerRef);
      if (verified.reference !== row.providerRef) {
        result.errors.push({ reference: row.providerRef, message: "Paystack returned a different transaction reference." });
        continue;
      }
      const kind = classifyGatewayStatus(verified.status);
      if (kind === "success") {
        result.outcomes.push(await processPaystackEvent(db, {
          event: "charge.success",
          data: { reference: verified.reference, amount: verified.amountKobo, currency: verified.currency },
        }));
      } else if (kind === "failed") {
        result.outcomes.push(await processPaystackEvent(db, { event: "charge.failed", data: { reference: verified.reference } }));
      } else if (now.getTime() - row.createdAt.getTime() >= ABANDONED_EXPIRY_MS) {
        result.outcomes.push(await processPaystackEvent(db, { event: "charge.failed", data: { reference: row.providerRef } }));
        result.expired += 1;
      }
    } catch (error) {
      result.errors.push({ reference: row.providerRef, message: error instanceof Error ? error.message.slice(0, 200) : "Unknown error" });
    }
  }
  return result;
}

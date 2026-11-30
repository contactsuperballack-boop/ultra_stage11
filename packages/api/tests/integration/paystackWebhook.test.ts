import { beforeEach, describe, expect, test } from "vitest";
import { db } from "@ultra/db";
import { processPaystackEvent, reconcilePendingPayments } from "../../src/lib/paystackWebhook";
import { GATEWAY_FAILURE_NOTE } from "../../src/lib/paymentStatus";
import { resetDatabase } from "./setup";
import { createAuthedCaller } from "./testHelpers";

const successEvent = (reference: string, amount = 100_000, currency = "NGN") => ({
  event: "charge.success",
  data: { reference, amount, currency },
});

async function createTopup(reference: string, amountNaira = 1_000n) {
  const { user } = await createAuthedCaller({ role: "REALTOR", phone: `+2348098${reference.slice(-6)}`, realtor: { agencyName: "Webhook Test Realty" } });
  const profile = await db.realtorProfile.findUniqueOrThrow({ where: { userId: user.id } });
  await db.paymentTransaction.create({ data: { realtorProfileId: profile.id, type: "TOPUP", amountNaira, providerRef: reference } });
  return { user, profile };
}

describe("Paystack webhook processing", () => {
  beforeEach(async () => resetDatabase());

  test("valid top-up credits the realtor balance once", async () => {
    const { profile } = await createTopup("wh_valid_000001");
    expect(await processPaystackEvent(db, successEvent("wh_valid_000001"))).toBe("applied");
    const updated = await db.realtorProfile.findUniqueOrThrow({ where: { id: profile.id } });
    expect(updated.creditBalanceNaira).toBe(1_000n);
  });

  test("sequential duplicate delivery does not double-credit", async () => {
    const { profile } = await createTopup("wh_dup_000001");
    await processPaystackEvent(db, successEvent("wh_dup_000001"));
    expect(await processPaystackEvent(db, successEvent("wh_dup_000001"))).toBe("alreadyProcessed");
    expect((await db.realtorProfile.findUniqueOrThrow({ where: { id: profile.id } })).creditBalanceNaira).toBe(1_000n);
  });

  test("ten concurrent duplicate deliveries credit only once", async () => {
    const { profile } = await createTopup("wh_concurrent_0001");
    const outcomes = await Promise.all(Array.from({ length: 10 }, () => processPaystackEvent(db, successEvent("wh_concurrent_0001"))));
    expect(outcomes.filter((outcome) => outcome === "applied")).toHaveLength(1);
    expect((await db.realtorProfile.findUniqueOrThrow({ where: { id: profile.id } })).creditBalanceNaira).toBe(1_000n);
  });

  test("amount mismatch is rejected and recorded without retrying", async () => {
    await createTopup("wh_mismatch_0001");
    expect(await processPaystackEvent(db, successEvent("wh_mismatch_0001", 90_000))).toBe("rejectedMismatch");
    const row = await db.paymentTransaction.findUniqueOrThrow({ where: { providerRef: "wh_mismatch_0001" } });
    expect(row.status).toBe("FAILED");
    expect(row.note).toMatch(/mismatch/i);
  });

  test("non-NGN currency is rejected", async () => {
    await createTopup("wh_currency_00001");
    expect(await processPaystackEvent(db, successEvent("wh_currency_00001", 100_000, "USD"))).toBe("rejectedMismatch");
  });

  test("missing and non-integer amounts are rejected", async () => {
    await createTopup("wh_amount_000001");
    expect(await processPaystackEvent(db, { event: "charge.success", data: { reference: "wh_amount_000001", currency: "NGN" } })).toBe("rejectedMismatch");
    await createTopup("wh_amount_000002");
    expect(await processPaystackEvent(db, successEvent("wh_amount_000002", 100_000.5))).toBe("rejectedMismatch");
  });

  test("unknown reference is acknowledged as unknown", async () => {
    expect(await processPaystackEvent(db, successEvent("wh_unknown_00001"))).toBe("unknownReference");
  });

  test("a different signed-in user cannot check another account's payment reference", async () => {
    await createTopup("wh_stranger_00001");
    const { caller } = await createAuthedCaller({ role: "BUYER", phone: "+2348098000999" });
    await expect(caller.payments.checkStatus({ reference: "wh_stranger_00001" })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  test("a failed charge marks a pending payment failed", async () => {
    await createTopup("wh_failed_pending_001");
    expect(await processPaystackEvent(db, { event: "charge.failed", data: { reference: "wh_failed_pending_001" } })).toBe("applied");
    const row = await db.paymentTransaction.findUniqueOrThrow({ where: { providerRef: "wh_failed_pending_001" } });
    expect(row.status).toBe("FAILED");
    expect(row.note).toMatch(/charge failed/i);
  });

  test("charge.failed received after success cannot reverse a successful payment", async () => {
    const { profile } = await createTopup("wh_failed_after_1");
    await processPaystackEvent(db, successEvent("wh_failed_after_1"));
    expect(await processPaystackEvent(db, { event: "charge.failed", data: { reference: "wh_failed_after_1" } })).toBe("alreadyProcessed");
    expect((await db.paymentTransaction.findUniqueOrThrow({ where: { providerRef: "wh_failed_after_1" } })).status).toBe("SUCCESS");
    expect((await db.realtorProfile.findUniqueOrThrow({ where: { id: profile.id } })).creditBalanceNaira).toBe(1_000n);
  });

  test("subscription activates once and extends access by 30 days", async () => {
    const { user, profile } = await createTopup("wh_subscribe_0001");
    await db.paymentTransaction.update({ where: { providerRef: "wh_subscribe_0001" }, data: { type: "SUBSCRIPTION" } });
    expect(await processPaystackEvent(db, successEvent("wh_subscribe_0001"))).toBe("applied");
    const updated = await db.realtorProfile.findUniqueOrThrow({ where: { id: profile.id } });
    expect(updated.subscriptionTier).toBe("PREMIUM");
    expect(updated.subscriptionExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 29 * 24 * 60 * 60 * 1000);
    expect(await processPaystackEvent(db, successEvent("wh_subscribe_0001"))).toBe("alreadyProcessed");
    expect((await db.user.findUniqueOrThrow({ where: { id: user.id } })).id).toBe(user.id);
  });

  test("commission overpayment clears the owed balance and flags manual review", async () => {
    const { user } = await createAuthedCaller({ role: "PROVIDER", phone: "+2348098000099", provider: { businessName: "Webhook Test Services" } });
    const profile = await db.providerProfile.findUniqueOrThrow({ where: { userId: user.id } });
    await db.providerProfile.update({ where: { id: profile.id }, data: { commissionOwedNaira: 500n } });
    await db.paymentTransaction.create({ data: { providerProfileId: profile.id, type: "COMMISSION_SETTLEMENT", amountNaira: 1_000n, providerRef: "wh_overpay_000001" } });
    expect(await processPaystackEvent(db, successEvent("wh_overpay_000001"))).toBe("needsReview");
    expect((await db.providerProfile.findUniqueOrThrow({ where: { id: profile.id } })).commissionOwedNaira).toBe(0n);
    const row = await db.paymentTransaction.findUniqueOrThrow({ where: { providerRef: "wh_overpay_000001" } });
    expect(row.status).toBe("SUCCESS");
    expect(row.note).toContain("overpaid by ₦500");
  });

  test("successful payment without an account owner is recorded for review", async () => {
    await db.paymentTransaction.create({ data: { type: "TOPUP", amountNaira: 1_000n, providerRef: "wh_ownerless_00001" } });
    expect(await processPaystackEvent(db, successEvent("wh_ownerless_00001"))).toBe("needsReview");
    const row = await db.paymentTransaction.findUniqueOrThrow({ where: { providerRef: "wh_ownerless_00001" } });
    expect(row.status).toBe("SUCCESS");
    expect(row.note).toMatch(/no realtor or provider owner/i);
  });

  test("pending payment older than 15 minutes is reconciled through the same processor", async () => {
    const { profile } = await createTopup("wh_reconcile_00001");
    await db.paymentTransaction.update({ where: { providerRef: "wh_reconcile_00001" }, data: { createdAt: new Date(Date.now() - 16 * 60 * 1000) } });
    const result = await reconcilePendingPayments(db, async (reference) => ({ status: "success", reference, amountKobo: 100_000, currency: "NGN" }));
    expect(result.checked).toBe(1);
    expect(result.outcomes).toEqual(["applied"]);
    expect((await db.realtorProfile.findUniqueOrThrow({ where: { id: profile.id } })).creditBalanceNaira).toBe(1_000n);
  });

  // --- A failed or abandoned checkout is not the end of the story: the customer may return and pay. ---

  const failedEvent = (reference: string) => ({ event: "charge.failed", data: { reference } });
  const agoMinutes = (m: number) => new Date(Date.now() - m * 60 * 1000);

  test("a late success after a gateway-reported failure is still credited, once", async () => {
    const { profile } = await createTopup("wh_late_000001");
    expect(await processPaystackEvent(db, failedEvent("wh_late_000001"))).toBe("applied");
    expect((await db.paymentTransaction.findUniqueOrThrow({ where: { providerRef: "wh_late_000001" } })).note).toBe(GATEWAY_FAILURE_NOTE);

    expect(await processPaystackEvent(db, successEvent("wh_late_000001"))).toBe("applied");
    const row = await db.paymentTransaction.findUniqueOrThrow({ where: { providerRef: "wh_late_000001" } });
    expect(row.status).toBe("SUCCESS");
    expect(row.note).toMatch(/after an earlier failure report/i);

    expect(await processPaystackEvent(db, successEvent("wh_late_000001"))).toBe("alreadyProcessed");
    expect((await db.realtorProfile.findUniqueOrThrow({ where: { id: profile.id } })).creditBalanceNaira).toBe(1_000n);
  });

  test("a failure recorded for a mismatch stays final even if a correct success arrives later", async () => {
    const { profile } = await createTopup("wh_final_000001");
    expect(await processPaystackEvent(db, successEvent("wh_final_000001", 90_000))).toBe("rejectedMismatch");
    expect(await processPaystackEvent(db, successEvent("wh_final_000001"))).toBe("alreadyProcessed");
    expect((await db.paymentTransaction.findUniqueOrThrow({ where: { providerRef: "wh_final_000001" } })).status).toBe("FAILED");
    expect((await db.realtorProfile.findUniqueOrThrow({ where: { id: profile.id } })).creditBalanceNaira).toBe(0n);
  });

  test("reconciliation leaves a recently abandoned checkout pending", async () => {
    await createTopup("wh_aband_000001");
    await db.paymentTransaction.update({ where: { providerRef: "wh_aband_000001" }, data: { createdAt: agoMinutes(60) } });
    const result = await reconcilePendingPayments(db, async (reference) => ({ status: "abandoned", reference, amountKobo: 100_000, currency: "NGN" }));
    expect(result.checked).toBe(1);
    expect(result.expired).toBe(0);
    expect((await db.paymentTransaction.findUniqueOrThrow({ where: { providerRef: "wh_aband_000001" } })).status).toBe("PENDING");
  });

  test("an abandoned checkout is closed out after 24 hours, and a late payment still reopens it", async () => {
    const { profile } = await createTopup("wh_expire_000001");
    await db.paymentTransaction.update({ where: { providerRef: "wh_expire_000001" }, data: { createdAt: agoMinutes(25 * 60) } });
    const result = await reconcilePendingPayments(db, async (reference) => ({ status: "abandoned", reference, amountKobo: 100_000, currency: "NGN" }));
    expect(result.expired).toBe(1);
    const closed = await db.paymentTransaction.findUniqueOrThrow({ where: { providerRef: "wh_expire_000001" } });
    expect(closed.status).toBe("FAILED");
    expect(closed.note).toBe(GATEWAY_FAILURE_NOTE);

    expect(await processPaystackEvent(db, successEvent("wh_expire_000001"))).toBe("applied");
    expect((await db.realtorProfile.findUniqueOrThrow({ where: { id: profile.id } })).creditBalanceNaira).toBe(1_000n);
  });

  test("one failing lookup does not stop the rest of the batch", async () => {
    await createTopup("wh_batch_000001");
    const { profile: second } = await createTopup("wh_batch_000002");
    for (const ref of ["wh_batch_000001", "wh_batch_000002"]) {
      await db.paymentTransaction.update({ where: { providerRef: ref }, data: { createdAt: agoMinutes(30) } });
    }
    const result = await reconcilePendingPayments(db, async (reference) => {
      if (reference === "wh_batch_000001") throw new Error("Paystack timed out");
      return { status: "success", reference, amountKobo: 100_000, currency: "NGN" };
    });
    expect(result.checked).toBe(2);
    expect(result.errors).toEqual([{ reference: "wh_batch_000001", message: "Paystack timed out" }]);
    expect(result.outcomes).toEqual(["applied"]);
    expect((await db.realtorProfile.findUniqueOrThrow({ where: { id: second.id } })).creditBalanceNaira).toBe(1_000n);
    expect((await db.paymentTransaction.findUniqueOrThrow({ where: { providerRef: "wh_batch_000001" } })).status).toBe("PENDING");
  });

  test("a lookup that answers for a different reference is refused and recorded", async () => {
    await createTopup("wh_wrongref_00001");
    await db.paymentTransaction.update({ where: { providerRef: "wh_wrongref_00001" }, data: { createdAt: agoMinutes(30) } });
    const result = await reconcilePendingPayments(db, async () => ({ status: "success", reference: "some_other_reference", amountKobo: 100_000, currency: "NGN" }));
    expect(result.errors).toHaveLength(1);
    expect(result.outcomes).toEqual([]);
    expect((await db.paymentTransaction.findUniqueOrThrow({ where: { providerRef: "wh_wrongref_00001" } })).status).toBe("PENDING");
  });

  test("payments older than 72 hours are left for a person, not reconciled automatically", async () => {
    await createTopup("wh_old_0000001");
    await db.paymentTransaction.update({ where: { providerRef: "wh_old_0000001" }, data: { createdAt: agoMinutes(80 * 60) } });
    const result = await reconcilePendingPayments(db, async (reference) => ({ status: "success", reference, amountKobo: 100_000, currency: "NGN" }));
    expect(result.checked).toBe(0);
  });
});

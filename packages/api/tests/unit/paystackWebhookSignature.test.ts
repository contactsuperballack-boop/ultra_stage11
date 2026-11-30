import { createHmac } from "node:crypto";
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { verifyWebhookSignature } from "../../src/lib/paystack";

describe("Paystack webhook signature", () => {
  test("rejects a missing signature", () => {
    process.env.PAYSTACK_SECRET_KEY = "test-paystack-secret";
    assert.equal(verifyWebhookSignature("{}", null), false);
  });

  test("rejects an invalid signature", () => {
    process.env.PAYSTACK_SECRET_KEY = "test-paystack-secret";
    assert.equal(verifyWebhookSignature("{}", "invalid"), false);
  });

  test("accepts a valid HMAC-SHA512 signature", () => {
    process.env.PAYSTACK_SECRET_KEY = "test-paystack-secret";
    const body = JSON.stringify({ event: "charge.success" });
    const signature = createHmac("sha512", process.env.PAYSTACK_SECRET_KEY).update(body).digest("hex");
    assert.equal(verifyWebhookSignature(body, signature), true);
  });
});

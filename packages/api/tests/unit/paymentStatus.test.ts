import test from "node:test";
import assert from "node:assert/strict";
import { ABANDONED_EXPIRY_MS, GATEWAY_FAILURE_NOTE, RECONCILE_WINDOW_MS, classifyGatewayStatus, isReopenableFailure } from "../../src/lib/paymentStatus";
import { secretsMatch } from "../../src/lib/secureCompare";

test("only an explicit success or failure is acted on; everything else waits", () => {
  assert.equal(classifyGatewayStatus("success"), "success");
  assert.equal(classifyGatewayStatus("failed"), "failed");
  for (const status of ["abandoned", "pending", "ongoing", "reversed", "queued", "", "SUCCESS", "something-new"]) {
    assert.equal(classifyGatewayStatus(status), "waiting", status);
  }
});

test("a gateway-reported failure can be reopened by a later success; other failures cannot", () => {
  assert.equal(isReopenableFailure({ status: "FAILED", note: GATEWAY_FAILURE_NOTE }), true);
  assert.equal(isReopenableFailure({ status: "FAILED", note: "Paystack amount or currency did not match the expected payment." }), false);
  assert.equal(isReopenableFailure({ status: "FAILED", note: null }), false);
  assert.equal(isReopenableFailure({ status: "FAILED" }), false);
  assert.equal(isReopenableFailure({ status: "SUCCESS", note: GATEWAY_FAILURE_NOTE }), false);
  assert.equal(isReopenableFailure({ status: "PENDING", note: GATEWAY_FAILURE_NOTE }), false);
});

test("reconciliation windows are sane: abandoned checkouts close out inside the reconciliation window", () => {
  assert.ok(ABANDONED_EXPIRY_MS < RECONCILE_WINDOW_MS);
  assert.ok(ABANDONED_EXPIRY_MS >= 60 * 60 * 1000);
});

test("secretsMatch accepts only the exact secret", () => {
  assert.equal(secretsMatch("Bearer abc123", "Bearer abc123"), true);
  assert.equal(secretsMatch("Bearer abc124", "Bearer abc123"), false);
  assert.equal(secretsMatch("Bearer abc12", "Bearer abc123"), false);
  assert.equal(secretsMatch("Bearer abc1234", "Bearer abc123"), false);
  assert.equal(secretsMatch("bearer abc123", "Bearer abc123"), false);
});

test("secretsMatch never matches missing or empty values", () => {
  assert.equal(secretsMatch(null, "x"), false);
  assert.equal(secretsMatch(undefined, "x"), false);
  assert.equal(secretsMatch("x", undefined), false);
  assert.equal(secretsMatch("x", null), false);
  assert.equal(secretsMatch("", ""), false);
  assert.equal(secretsMatch("anything", ""), false);
});

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  SERVICE_PRICE_AUTO_CONFIRM_AFTER_DAYS,
  SERVICE_PRICE_AUTO_CONFIRM_AFTER_MS,
  SERVICE_PRICE_REMINDER_AFTER_HOURS,
  SERVICE_PRICE_REMINDER_AFTER_MS,
  autoConfirmDeadline,
  formatAutoConfirmDeadline,
} from "../../src/servicePriceTiming";

const proposedAt = new Date("2026-12-01T09:00:00.000Z");

describe("service price timing", () => {
  test("the reminder comes after 48 hours and auto-confirmation after 7 days", () => {
    assert.equal(SERVICE_PRICE_REMINDER_AFTER_HOURS, 48);
    assert.equal(SERVICE_PRICE_AUTO_CONFIRM_AFTER_DAYS, 7);
    assert.equal(SERVICE_PRICE_REMINDER_AFTER_MS, 48 * 3_600_000);
    assert.equal(SERVICE_PRICE_AUTO_CONFIRM_AFTER_MS, 7 * 24 * 3_600_000);
  });

  test("the reminder always precedes automatic confirmation", () => {
    assert.ok(SERVICE_PRICE_REMINDER_AFTER_MS < SERVICE_PRICE_AUTO_CONFIRM_AFTER_MS);
  });

  test("the deadline is exactly seven days after the proposal", () => {
    assert.equal(autoConfirmDeadline(proposedAt).toISOString(), "2026-12-08T09:00:00.000Z");
  });

  test("the customer-facing deadline is a Lagos calendar date", () => {
    // 23:30 UTC on 1 Dec is 00:30 on 2 Dec in Lagos (UTC+1), so the deadline date is 9 Dec, not 8 Dec.
    const lateEvening = new Date("2026-12-01T23:30:00.000Z");
    assert.match(formatAutoConfirmDeadline(lateEvening), /9/);
  });
});

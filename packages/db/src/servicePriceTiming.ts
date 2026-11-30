/**
 * Timing rules for the Home Services final-price confirmation window.
 * Pure and dependency-free so the web UI, the API and the follow-up job all
 * read the same numbers, and so the rules can be unit tested without a
 * database (tests/unit/servicePriceTiming.test.ts).
 *
 * Policy (owner decision, Stage 18): a provider-submitted final price that the
 * customer neither confirms nor disputes is not left hanging. The customer is
 * reminded after 48 hours and the price is confirmed automatically after
 * 7 days. A dispute at any point before then stops the clock and goes to
 * support.
 */
export const SERVICE_PRICE_REMINDER_AFTER_HOURS = 48;
export const SERVICE_PRICE_AUTO_CONFIRM_AFTER_DAYS = 7;

const HOUR_MS = 60 * 60 * 1000;
export const SERVICE_PRICE_REMINDER_AFTER_MS = SERVICE_PRICE_REMINDER_AFTER_HOURS * HOUR_MS;
export const SERVICE_PRICE_AUTO_CONFIRM_AFTER_MS = SERVICE_PRICE_AUTO_CONFIRM_AFTER_DAYS * 24 * HOUR_MS;

/** The moment a still-unanswered proposal will be confirmed automatically. */
export function autoConfirmDeadline(proposedAt: Date): Date {
  return new Date(proposedAt.getTime() + SERVICE_PRICE_AUTO_CONFIRM_AFTER_MS);
}

/** Human-readable deadline for customer-facing copy, e.g. "6 Dec 2026". */
export function formatAutoConfirmDeadline(proposedAt: Date): string {
  return autoConfirmDeadline(proposedAt).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" });
}

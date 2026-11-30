# Stage 18 — price-confirmation follow-up

Fixes the review findings on Stage 17 (O4 final-price confirmation) and adds the owner-approved rule for prices the customer never answers.

## What changed

1. **Provider rate limit restored.** `completeOccurrence` lost its `service-occurrence-complete` limit in Stage 17; it is back.
2. **Unanswered prices no longer hang.** A provider-submitted price the customer ignores gets one reminder after 48 hours and is confirmed automatically after 7 days (new status `AUTO_CONFIRMED`, no confirming customer recorded). A dispute at any time stops the clock. Both sides are notified. Run by `POST /api/internal/service-price-followup` (hourly, `CRON_SECRET`). Timing constants are in `packages/db/src/servicePriceTiming.ts`; customer and provider screens and notifications now state the deadline.
3. **Disputes link to their job by id.** `SupportTicket.serviceRequestId` / `serviceOccurrenceId` replace parsing the subject line. The migration back-fills tickets opened under Stage 17.
4. **Admin no-charge outcome.** `adminResolveFinalPrice` takes `outcome: SET_PRICE | NO_CHARGE`. NO_CHARGE closes the job (`CANCELLED`) with no commission, and still resolves the ticket and writes the audit row.
5. **Race and state guards.** The provider submission now requires the job to still be open. A customer can no longer cancel after a final price is submitted (cancel is also a guarded write). Settlement requires the job to still be `ACCEPTED`/`IN_PROGRESS` (visits: `IN_PROGRESS`). Settling a visit no longer reactivates an agreement the customer had cancelled.
6. **One settlement path.** Customer confirmation, automatic confirmation and admin resolution all run through `packages/api/src/lib/servicePriceSettlement.ts`. The commission, ledger and balance code exists once instead of six times.

## Migration

`20261129180000_home_services_price_followup` — additive: three enum values, two reminder columns, two ticket link columns with foreign keys (`ON DELETE SET NULL`) and indexes, and the back-fill. It must run after `20261129120000_home_services_price_confirmation`.

## How it was verified

- All changed TypeScript/TSX files parse with no syntax errors.
- `packages/db/tests/unit/servicePriceTiming.test.ts` passes (4/4).
- The settlement and follow-up code was run against an in-memory stand-in for the database, covering: 7-day auto-confirmation, one 48-hour reminder, disputed and cancelled jobs untouched, re-runs billing nothing twice, customer-first and wrong-customer cases, a cancelled agreement staying cancelled, admin set-price and no-charge (ticket and audit written), full rollback on a ledger failure, and one failing item not stopping the batch. This checks the logic, not Prisma or Postgres behaviour.

## Not run

- Prisma validation and client generation; applying either Stage 17 or Stage 18 migration to a database (including the back-fill SQL).
- The new and existing PostgreSQL integration tests (`serviceRequests.test.ts` gained eight), full typecheck, lint, Playwright, production build.
- The hourly schedule itself on a real deployment.
- Mobile parity for confirmation, dispute and the deadline text.

## Decisions still open

- After auto-confirmation the customer cannot dispute in the app; they would have to contact support. Decide whether to allow a short post-confirmation window.
- The admin "no charge" outcome sets the request to `CANCELLED`. Confirm that is the status you want in reports.

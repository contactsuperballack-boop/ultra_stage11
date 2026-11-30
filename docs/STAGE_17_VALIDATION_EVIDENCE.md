# Stage 17 validation evidence — O4 Home Services price confirmation

Date: 2026-11-29

## Completed source changes

- Added `ServicePriceConfirmationStatus` and price proposal/confirmation/dispute/admin-resolution fields to `ServiceRequest` and `ServiceOccurrence`.
- Added additive Prisma migration `20261129120000_home_services_price_confirmation`.
- Provider completion now submits a proposed final amount; no commission is accrued at proposal time.
- Customer confirmation atomically completes the job/visit, records the customer-confirmed amount and commission, increments the provider balance, and writes the commission ledger entry.
- Customer disputes create a high-priority `HOME_SERVICES` support ticket and keep commission unbilled.
- Admin dispute resolution checks that the ticket belongs to the request/occurrence, resolves the ticket, records the resolved amount and admin identity/timestamp, creates commission ledger entry and balance increment, and writes an `AdminAuditLog` row in one transaction.
- Added customer web confirmation/dispute controls, provider web submission/waiting states, and admin disputed-price queue/resolution controls.
- Updated Home Services, operations and migration documentation.

## Checks actually executed

- TypeScript/TSX syntax transpilation: 240 files parsed, zero syntax diagnostics, zero parser errors.
- O4 schema/migration/source consistency assertions: 11/11 passed.
- Confirmed the Stage 17 migration contains both service table alterations, new notification enum values, and admin resolution metadata.

## Not executed / not proven

- Prisma schema validation or Prisma Client generation.
- Migration application against `ultra_dev`, staging or production.
- PostgreSQL integration tests, including the modified `serviceRequests.test.ts` and `analytics.test.ts`.
- Full TypeScript typecheck, lint, unit suite, Playwright, production build or mobile device tests.
- Mobile UI parity for final-price confirmation/disputes.
- Live staging activation with real providers and customer accounts.

The dependency install and database toolchain are not available in this build environment. Static syntax parsing is not a substitute for typechecking or execution. Keep Home Services disabled in production until migration, integration, end-to-end, mobile and staging acceptance gates pass and the owner records release approval.

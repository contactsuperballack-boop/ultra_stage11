# ULTRA Stage 11 working-copy evidence — 2026-11-26

## Source and workspace

- Source inspected: user-uploaded `Stage_10.zip` (1,502,853 bytes) and `REMAINING_BUILD_INSTRUCTIONS.md`.
- Working directory: `ultra_sprint0/` extracted from the supplied Stage 10 archive.
- The archive does not contain `.git` metadata. The GitHub connector is not connected, so no branch, commit or pull request was created.
- The working copy is a source patch package, not a deployed build.

## Implemented in this working copy

### D3 — verification-document uploads

- `uploadFile` now accepts options for optimization and upload purpose.
- Identity verification flows opt out of image optimization and validate JPEG/PNG/PDF only, with a 10MB client-side limit. Unsupported HEIC/HEIF and other formats receive the requested JPG/PNG/PDF guidance.
- Listing-photo optimization remains the default for existing listing-photo uploads; video and model flows are unchanged.
- Added API integration regressions for WebP rejection and the 10MB server-side limit.
- Not yet proven on a real phone or staging R2 bucket.

### P1 — Paystack safety

- Extracted webhook ledger processing to `packages/api/src/lib/paystackWebhook.ts` with explicit outcomes: ignored, alreadyProcessed, unknownReference, rejectedMismatch, applied, needsReview.
- Signature validation now uses constant-time comparison. Permanent amount/currency mismatches are recorded with a note; transient database failures still return HTTP 500 for provider retry.
- Duplicate and concurrent deliveries use an atomic PENDING-to-SUCCESS claim. Charge-failed events cannot reverse an already successful payment.
- Commission overpayments clear the outstanding balance to zero and record the excess for manual refund/credit review rather than throwing and creating a retry loop.
- Added a 15-minute pending-payment reconciliation function and a secret-protected `POST /api/internal/reconcile-payments` route.
- Added an account-scoped “Check status” procedure and buttons to realtor/provider billing histories. Added status filtering to the admin transaction ledger.
- Live Paystack secret keys are blocked unless explicitly enabled; the pilot environment guard rejects enabling live payments.
- Added integration coverage for top-up, sequential/concurrent duplicates, mismatch, non-NGN, missing/non-integer amount, unknown reference, failure-after-success, subscription, commission overpayment, ownerless transaction, reconciliation and cross-account access. Added signature tests.
- Tests were authored but not executed in this environment.

### O1 — trust wording

- Renamed public realtor badges to `ID-REVIEWED REALTOR` across web and mobile surfaces.
- Removed “trusted” and “Verified. Trusted. Real.” public-facing copy; added an explicit statement that ULTRA review is not a title/ownership guarantee.
- Retained the exact owner-approved brand phrase `Verified Property Marketplace` in metadata.
- Added `docs/TRUST_WORDING_REGISTER.md`, a narrow allow-list and a CI guardrail script.

### O2 — ratings out

- Removed rating fields from public realtor/provider projections and realtor/provider dashboard API responses.
- Removed the provider rating card and invented seed ratings. Kept schema fields dormant with comments.
- Added public projection tests.

### O3 — domains and contacts

- Added owner-confirmed WhatsApp contact `0810 203 7871` as digits-only `2348102037871` in environment examples and deployment documentation.
- Documented weekday support hours, Monday–Friday 09:00–17:00. Support email and named on-call owner remain unset because they have not been supplied.
- Removed the old production API URL from the mobile EAS production profile. Production mobile builds now fail closed until the replacement `API_URL` is configured.
- Expanded pilot environment validation for support contacts, media host, cron secret, consistent Home Services flags, mortgage-off, and live-Paystack-off.

### D1/D2 migration and CI safety

- The baseline generator now refuses to create a baseline alongside the existing Stage 08/09 migration directories. This avoids a known duplicate-object failure.
- Removed the stray `packages/db/prisma/migration_lock.toml`; retained the canonical `packages/db/prisma/migrations/migration_lock.toml`.
- Updated migration verification to apply committed migrations with `migrate deploy` and run a shadow-database drift check.
- Updated CI to use `migrate deploy` plus drift checking instead of `prisma db push`, and added a non-blocking production dependency audit and the trust wording guardrail.
- **Not completed:** Stage 08/09 migration folders were not deleted because no database history or deployment credentials were available to prove they have never been applied. The lockfile is still missing.

## Checks actually run

| Check | Result |
|---|---|
| TypeScript/TSX parser over `apps/` and `packages/` | 238 files parsed; 0 syntax diagnostics |
| Verification upload validator smoke check | Passed: JPEG 3MB/PDF 5MB accepted; HEIC/WebP and files over 10MB rejected |
| Public projection + webhook-signature smoke checks | Passed: rating keys absent; valid HMAC accepted; invalid/missing signatures rejected |
| `scripts/check-trust-wording.mjs` | Passed |
| `node --check` on JavaScript/MJS files | Passed |
| JSON parse (`apps/mobile/eas.json`, allow-list) | Passed |
| CI workflow YAML parse | Passed |
| `bash -n` on migration scripts | Passed |
| Pilot environment positive fixture | Passed |
| Pilot environment negative fixture (stale production domain, mismatched Home Services flags, mortgage on, live Paystack on) | Correctly rejected |
| Migration baseline safety guard | Correctly refused to generate while Stage 08/09 migration folders remain |

## Checks not run / remaining blockers

- Full pnpm install, lockfile generation, lint, TypeScript typecheck, unit tests and integration tests: not run. `pnpm` is not installed, Corepack could not download it because registry DNS/network access failed.
- Postgres migration deploy, schema drift check, Prisma validation, seed and integration suite: not run. Docker is not installed and no database credentials were supplied.
- Playwright browser tests, real phone upload, Termii network matrix, Paystack test-mode/webhook staging proof, R2 public/private access, push notifications, Sentry/PostHog, backup/restore: not run.
- D1 cannot be completed safely until `_prisma_migrations` is inspected in every database that may have received Stage 08/09. Do not delete those folders until this is confirmed.
- D2 frozen install still cannot pass without generating and committing `pnpm-lock.yaml`.
- O3 production environment cannot pass until the production domain, support email, media host and named on-call owner are supplied/configured.
- O4 customer-confirmed final-price commission workflow remains blocked on the migration baseline and requires a new schema migration, integration tests and staging release evidence.
- P2 image budget and P3 alerting require staging measurements and configured services.
- C6 legal review and release approvals require counsel/owner action.

No claim of production readiness or pilot readiness is made by this package.

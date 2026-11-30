# Stage 15 — D3 identity uploads and P1 Paystack hardening audit

Date: 2026-11-29
Base: Stage 14 D2 CI/E2E working copy

## Scope and result

This stage audits the D3 and P1 implementation already present in the Stage 14 source. It does not claim a production deployment or a successful full test run. The source has been retained and the evidence gaps are recorded below.

## D3 — Identity document upload

### Source implementation confirmed

- `apps/web/lib/upload.ts` defines a 10 MiB maximum and allows only JPEG, PNG and PDF for verification documents.
- Verification documents are validated before presigning and are uploaded without the listing-photo image optimizer when `optimise: false` is supplied.
- Both `apps/web/app/dashboard/verification/page.tsx` and `apps/web/app/partner/verification/page.tsx` pass `optimise: false` and `purpose: "verification-doc"`.
- `packages/api/src/lib/storage.ts` independently enforces JPEG/PNG/PDF and the 10 MiB limit for `verification-doc`; WebP is not in the allowlist.
- Verification documents are placed in the private bucket and return `publicUrl: null`; read access uses a short-lived signed URL through the admin-facing read path.
- `packages/api/tests/integration/uploads.test.ts` covers valid PDF, no public URL, WebP rejection, size limit, unsupported video, role restrictions and unauthenticated access.

### Remaining proof

- No browser-level test was found for the two verification pages uploading a real 3 MB JPEG and 5 MB PDF, including inspection of the actual PUT `Content-Type` and successful form submission.
- No HEIC/HEIF browser negative-case test was found.
- A real phone upload and admin legibility check on staging remain outstanding.

## P1 — Paystack safety

### Source implementation confirmed

- Webhook signature verification occurs before event processing in `apps/web/app/api/webhooks/paystack/route.ts`.
- Business outcomes are explicit: `ignored`, `alreadyProcessed`, `unknownReference`, `rejectedMismatch`, `applied`, `needsReview`.
- Amount and currency are checked against the stored NGN amount in kobo; non-integer, unsafe, missing and mismatched amounts are rejected.
- An atomic conditional claim inside a database transaction prevents duplicate crediting.
- A later success can reopen a gateway-reported failure, while a mismatch failure is not reopened.
- Commission settlement overpayment clears the outstanding balance only to zero and records the excess for manual refund or credit review.
- Missing account owners and unsupported transaction types are recorded for manual review.
- `apps/web/app/api/internal/reconcile-payments/route.ts` is protected by `CRON_SECRET` and uses constant-time secret comparison.
- Reconciliation checks pending Paystack transactions older than 15 minutes, applies the same payment processor, and isolates per-reference lookup failures.
- The billing page exposes a per-transaction “Check status” action, and the admin payment page exposes failed rows and their reason notes.
- `packages/api/tests/integration/paystackWebhook.test.ts` contains 22 test cases, including sequential and concurrent duplicates, mismatch/currency/amount rejection, unknown reference, ownership protection, failure-after-success, subscription, commission overpayment, ownerless payment, reconciliation, late success and batch failure isolation.
- `packages/api/tests/unit/paystackWebhookSignature.test.ts` covers missing, invalid and valid HMAC-SHA512 signatures.

### Remaining proof

- The integration and unit tests have not been executed in this environment because dependencies are not installed and the database/Redis test services are unavailable.
- Verify the scheduled deployment invokes `POST /api/internal/reconcile-payments` every 10 minutes and supplies `Authorization: Bearer $CRON_SECRET`.
- Run Paystack test-mode initialization, successful payment, failed card, repeated webhook and delayed webhook against staging.
- Live Paystack must remain disabled for the first pilot cohort until test evidence and business verification are complete.

## Validation performed in this stage

- Parsed 13 JSON files: passed.
- Ran `node --check` across repository `.js` and `.mjs` files: passed.
- Parsed `.github/workflows/ci.yml` with YAML parser: passed.
- Confirmed there is no root `node_modules` directory; dependency-backed TypeScript, Prisma, Vitest, Playwright and production-build commands were not run.

## Release status

D3 implementation is present; D3 staging/device acceptance remains open.
P1 implementation and test cases are present; P1 runtime execution and staging gateway proof remain open.
Neither D3 nor P1 should be marked fully signed off until the outstanding proof above is attached.

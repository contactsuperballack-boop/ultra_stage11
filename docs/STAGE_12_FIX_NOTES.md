# Stage 12 fix notes

Baseline: Stage 11 working copy. Scope: six problems found when reviewing Stage 11 against `ULTRA_PILOT_REMAINING_BUILD_INSTRUCTIONS.md`. This stage changes source only; it was produced without `pnpm`, Docker or Postgres, so nothing below that needs them has been run.

## What changed

### 1. Mobile typecheck failure (`apps/mobile/src/screens/ServicesScreen.tsx`)
`providerMeta` was declared twice in the style sheet. TypeScript rejects duplicate keys (TS1117) and the second copy silently replaced the first, dropping its top margin. The service-area line now has its own `serviceAreaText` style.

### 2. A late payment could be lost (`packages/api/src/lib/paystackWebhook.ts`, `paymentStatus.ts`, `routers/payments.ts`)
- Before: an abandoned or failed checkout was marked `FAILED` permanently. If the customer came back and paid, the success event hit `alreadyProcessed` and the money was never credited.
- Now only an explicit gateway `failed` is acted on. `abandoned`, `pending` and any unrecognised status mean "wait". The "Check payment status" button no longer fails a payment that is merely abandoned.
- A failure recorded because the gateway said so carries the fixed note `GATEWAY_FAILURE_NOTE`. A later `charge.success` for that reference is claimed and credited (once). Failures recorded for amount/currency mismatch use different notes and stay final.
- Reconciliation closes out an abandoned checkout only after 24 hours, and even then a late success reopens it. It looks only at payments created in the last 72 hours so old abandoned rows cannot crowd out newer ones; older ones need a person.
- **To confirm in Paystack test mode:** I could not confirm here whether a customer can still complete payment on an earlier abandoned checkout. The code is correct either way; the test-mode check tells you how often the reopen path will actually be used.

### 3. Reconciliation hardening (`reconcilePendingPayments`, `app/api/internal/reconcile-payments/route.ts`)
- The bearer secret is compared in constant time (`secretsMatch` in `packages/api/src/lib/secureCompare.ts`).
- One failing lookup no longer aborts the batch. Failures are collected, returned as an error count, and each is sent to `reportError` so it reaches Sentry.
- A lookup that answers for a different reference is refused and recorded.

### 4. Trust wording (`scripts/trust-wording-patterns.mjs`, `check-trust-wording.mjs`, `trust-wording.test.mjs`)
- The guard covered five phrases and passed while "Verified homes", "Verified land", "Latest verified listings" and "Verified provider" were still in the product. Its rules are now a separate, unit-tested module and cover verified + listing/realtor/provider nouns, `verified only`, `verified by ULTRA`, `verified & recommended`, `certified`, and title/registry clearance claims. Honest disclaimers ("aren't independently verified by ULTRA") and the approved brand phrase (in its allow-listed file only) are allowed.
- Wording fixed where the broadened guard found it: `/buy`, `/land`, `/search`, `/to-let`, the latest-listings heading, the "Verified only" filter label, the mobile listing card ("Reviewed by ULTRA"), the mobile section title ("Reviewed listings"), the mobile home-services alert, the provider badge tooltip, and provider account-state errors ("approved provider account").
- CI runs the guard's tests before the scan. `docs/TRUST_WORDING_REGISTER.md` lists every change.

### 5. Stale staging domain (`apps/mobile/eas.json`)
The `preview` profile no longer hard-codes a staging hostname. Like `production`, it now fails closed: the build stops with a clear error until `API_URL` is set in that EAS environment for an owner-confirmed domain. `docs/DEPLOYMENT.md` says so.

### 6. Contact number in examples (`.env.example`)
The support WhatsApp number is no longer shipped as an example default. Set it per environment in the deployment secrets; `scripts/check-pilot-env.mjs` still refuses to pass without it. `docs/DEPLOYMENT.md` keeps the owner's support-channel section, and `docs/BUILD_EVIDENCE_2026-11-26.md` is left untouched as a historical record (its line about environment examples is superseded by this note).

## Tests added

| Where | What | Runnable here? |
|---|---|---|
| `packages/api/tests/unit/paymentStatus.test.ts` | gateway-status classification, reopenable-failure rule, reconciliation windows, constant-time secret comparison | yes, 5/5 pass |
| `scripts/trust-wording.test.mjs` | the guard's rules: what it flags, what it allows, comments and identifiers, brand-phrase scoping | yes, 4/4 pass |
| `packages/api/tests/integration/paystackWebhook.test.ts` (+7) | late success after a gateway failure credits once; a mismatch failure stays final; a recent abandoned checkout stays pending; a 24-hour-old abandoned checkout closes out and still reopens; one failing lookup does not stop the batch; a different-reference answer is refused; payments older than 72 hours are left for a person | no, needs Postgres |

## Verified in this stage (without the toolchain)

- All 240 TypeScript files in the four packages parse with no syntax errors (the Stage 11 duplicate-key error is gone).
- `packages/db` unit tests: 107 of 107. `packages/api` unit tests: 29 of 30; the one failure is `tokens.test.ts` needing the `jsonwebtoken` package, which is not installed in the review sandbox.
- The trust-wording guard passes on the codebase, and its tests pass.
- `scripts/check-pilot-env.mjs` exits 1 on an empty production environment.
- `.github/workflows/ci.yml` and `apps/mobile/eas.json` are valid YAML/JSON.

## Still open (unchanged by this stage)

1. **Migrations (D1).** Both `stage_08` and `stage_09` migration folders are still present and there is no baseline, so a fresh database cannot be built. Decision needed: has any database, including a developer database, ever applied them? If no, delete the two folders and run `bash scripts/generate-migration-baseline.sh`, review the SQL, then `pnpm verify:migration`. If a database did apply them, reset that database first.
2. **Lockfile.** No `pnpm-lock.yaml`, so `pnpm install --frozen-lockfile` fails at CI step one.
3. **Everything that needs tools and an environment:** install, lint, typecheck, the 21 integration test files, the Playwright critical path, dependency and static scans, the backup restore drill, and the live integration passes (SMS, Paystack test mode, R2, push, Sentry, PostHog).
4. **Product items blocked on migrations or staging:** customer confirmation of the final price for Home Services, image-size measurement, alerts and uptime, legal review, store release.

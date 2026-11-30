# Stage 16 — Trust wording, ratings and contact configuration

Date: 2026-11-29
Base: Stage 15 D3 / Paystack audit working copy

## O1 — Trust wording

- Kept the exact owner-approved brand line **Verified Property Marketplace** in web metadata. The allowlist remains restricted to `apps/web/app/layout.tsx`.
- Standardized the realtor identity badge to compact **VR** monogram with a blue checkmark in the shared web badge and public realtor profile. Listing cards and mobile listing/search surfaces already use this wording.
- Added `docs/TRUST_WORDING_REGISTER.md` to record the surface, what is actually reviewed, wording decision and remaining owner sign-off.
- Expanded `scripts/check-trust-wording.mjs` to scan `apps/web/lib` in addition to web routes/components and mobile source.
- Updated the historical Stage 12 note so it no longer repeats the previous staging hostname as a build target.

Validation: `node scripts/trust-wording.test.mjs` passed 4/4 tests; `node scripts/check-trust-wording.mjs` passed. This is a source scan, not owner sign-off.

## O2 — Ratings stay out

The Stage 15 source already had the partner dashboard rating card removed, no `rating` in `PUBLIC_REALTOR_PROFILE_SELECT` or `PUBLIC_PROVIDER_PROFILE_SELECT`, no seeded 4.9/4.8 values, and unit tests asserting public projections do not expose ratings. Stage 16 preserves this. Schema rating columns are retained but explicitly documented as reserved for a future owner-approved feature; the separate `Review.rating` data model is not exposed through the reviewed public profile projections.

Validation: source inspection confirms no rating field in either safe public projection, no rating UI in partner dashboard, and no rating seeding in `packages/db/prisma/seed.ts`. The TypeScript unit test was not executed because workspace dependencies are not installed.

## O3 — Domain and support contacts

- Set the owner-confirmed WhatsApp contact in `.env.example` as `2348102037871` for both public and server-side settings. The displayed number remains **0810 203 7871**.
- Kept support email blank because the owner has not supplied a monitored address.
- Kept the production domain unset; production must not use `ultraapp.ng`. Staging hostname and mobile API URL are owner-configured, not assumed.
- Kept support hours as Monday–Friday, 09:00–17:00 Africa/Lagos, and retained the requirement for a named support/on-call owner before alert routing.
- Kept Home Services and live Paystack disabled by default.

Validation: `scripts/check-pilot-env.mjs` passed using temporary test-only environment values with both service flags false, mortgage false and live Paystack false. No real provider credentials or deployment endpoints were tested.

## Still open

- Owner review/sign-off of `docs/TRUST_WORDING_REGISTER.md`.
- Actual support email and named support/on-call owner.
- Confirmed staging and production domains, media host and EAS API URLs.
- Run TypeScript projection tests, full lint/typecheck/build and CI after installing dependencies.
- Do not enable Home Services or live Paystack until their release gates pass.

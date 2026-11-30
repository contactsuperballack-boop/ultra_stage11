# Stage 18 — owner decisions and acceptance notes

Date: 2026-11-29

## Owner-approved product changes

- Realtor identity presentation: replace the text label with a compact `VR` monogram and a precisely positioned blue checkmark. The accessible tooltip explains that phone/identity documents were reviewed; it does not imply title verification or a property guarantee.
- Listing realtor summary: use the public profile label `Nora Danjuma`, show the response-time label (seeded sample: typically replies within 2 hrs; nothing in the code computes `responseTimeMins` yet, so real profiles show no label until that is built), and link to the realtor's standard public profile and live listings. The profile also identifies the account holder as `Robert James · Realtor`.
- Seed profiles: Nora Danjuma — Buyer; Robert James — Realtor; Umar Sani — Provider; Ops Admin — Admin; Founder — Super Admin. The realtor's public agency/profile display label defaults to `Nora Danjuma`. Running `pnpm db:seed` updates existing seeded names/profile labels through upserts and now updates matching seeded listing/offerings by title instead of duplicating them.
- Home Services: owner approved enablement for the supervised MVP pilot. `.env.example` now sets both API and web flags to true. External hosting secrets are not modified by a source archive; set `HOME_SERVICES_ENABLED=true` and `NEXT_PUBLIC_HOME_SERVICES_ENABLED=true` together, and pass `HOME_SERVICES_ENABLED=true` to mobile builds.
- Buyer support: buyers may optionally attach one PDF to a support request. Uploads use the existing 10MB document maximum, are stored in the private R2 bucket, and are readable only by administrators through a five-minute signed URL. Other roles cannot presign or attach support PDFs.

## P2 — image loading

Listing cards and detail gallery images now declare intrinsic dimensions and asynchronous decoding; card/thumbnail images lazy-load and the detail hero receives high fetch priority. The actual Slow 4G / mid-range Android measurement is not available in this environment. Do not claim the 2.5MB first-screen image budget or 4-second LCP target has passed until measured on staging.

## P3 — monitoring

Added authenticated `GET /api/health/deep`. It checks database connectivity, the latest completed Prisma migration, Redis and private R2 bucket access. It requires `Authorization: Bearer <HEALTHCHECK_SECRET>` or `CRON_SECRET`. Uptime-provider configuration, Sentry alert routing and an intentional dependency-failure drill still need to be completed by the operator.

## Support attachment migration

Added additive migration `20261129190000_support_pdf_attachment` with `SupportTicket.attachmentKey`, `attachmentName` and `attachmentSize`. Apply using `pnpm prisma migrate deploy` after installing dependencies and validating the target database migration history.

## Checks executed in this environment

- TypeScript/TSX syntax transpilation: 241 source files, zero parser errors.
- JSON package manifests parsed successfully (5 manifests); CI YAML parsed; repository JavaScript/MJS syntax checks passed; trust wording guardrail passed; pilot environment consistency check passed with test-only values.
- Full TypeScript typecheck, Prisma validation/generation, PostgreSQL migration, integration tests, Playwright, production build and mobile device acceptance were not run because dependencies and a database runtime are unavailable in this environment.

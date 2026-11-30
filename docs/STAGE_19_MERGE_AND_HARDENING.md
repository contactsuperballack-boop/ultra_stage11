# Stage 19 — merged tree and hardening

Combines the owner-approved Stage 18 P2/P3 work (profiles, support PDFs, image loading, deep health) with the Stage 18 price-confirmation follow-up, and hardens the new surfaces. Home Services is enabled for the pilot.

## Merge

`20261129180000_home_services_price_followup` applies before `20261129190000_support_pdf_attachment`; both touch `SupportTicket` columns that do not overlap. Docs from both stages are kept: `STAGE_18_P2_P3_*`, `STAGE_18_OWNER_DECISIONS_AND_ACCEPTANCE.md` and `STAGE_18_PRICE_CONFIRMATION_FOLLOWUP.md`.

## Hardening added

1. **Deep health migration check.** Reports `failed` (a migration started and never finished), `missing`, `pending` (the `EXPECTED_MIGRATION` folder is not applied) or `ok`. Set `EXPECTED_MIGRATION="$(node scripts/latest-migration.mjs)"` at deploy time.
2. **Deep health secret** is compared in constant time. A missing `REDIS_URL` degrades the status in production only.
3. **Support PDFs are verified, not trusted.** On ticket creation the server checks that the object exists in the private bucket, that it really starts with the PDF signature, that its stored type is PDF and that it is within 10 MB. The stored size replaces the client's claim.
4. **Admin download.** A button (a mutation, not a background query) mints a 5-minute link that forces a download (`attachment`), and every request writes a `SUPPORT_ATTACHMENT_ACCESSED` audit row.
5. **Identity mark (VR).** Now a button: the explanation opens on tap and keyboard as well as hover, so the "not a property-title guarantee" caveat is readable on phones.

## Required before relying on it

- Schedule `POST /api/internal/service-price-followup` hourly (see `docs/DEPLOYMENT.md`). Home Services is on, so without it ignored prices are never reminded or confirmed.
- Set `HEALTHCHECK_SECRET` and `EXPECTED_MIGRATION` in staging and production, and confirm the R2 token allows `HeadBucket`.
- Run the P2/P3 drills in `STAGE_18_P2_P3_PERFORMANCE_MONITORING.md` (image budget, dependency-failure alert).

## Not done, and why

- **Malware scanning of support PDFs.** Needs a scanning service; the download is forced and logged in the meantime.
- **Mobile.** The VR change, the price deadline text and the confirm/dispute screens have not been brought to mobile.
- **Response time.** Nothing computes `responseTimeMins`; the label only shows for seeded profiles.
- **Demo data.** The buyer and the realtor's public label are both "Nora Danjuma" by owner instruction; consider distinct names for demos.
- **Verification.** Nothing needing dependencies or a database has run: Prisma validation, migrations, typecheck, integration tests (including the 3 new support tests and the 8 price tests), Playwright, build.

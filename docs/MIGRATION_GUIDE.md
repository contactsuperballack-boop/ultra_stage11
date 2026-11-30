# Migration Baseline & Testing — Sprint 0

Status: **baseline replacement is present in this working copy; database verification remains outstanding**. The supplied `20261123230233_init` migration is retained byte-for-byte. The owner confirmed that the Stage 08/09 migrations were not applied to local `ultra_dev`; this confirmation does not establish their status in staging or production. This document is written to be followed exactly on a machine that has the required tooling and database access.

I deliberately do **not** hand-write `migration.sql`. Prisma's SQL generation is mechanical but exact — column types, `ON DELETE` behavior on each relation, index naming — and a hand-written guess that's subtly wrong creates schema drift. `scripts/generate-migration-baseline.sh` uses `prisma migrate diff --from-empty`; `scripts/verify-migration.sh` applies the committed migration history to a disposable Postgres and checks schema drift. A fake success path is worse than a loud failure.

## Pre-flight schema audit (done, zero risk, no DB needed)

Checked by hand for the specific things that make `prisma migrate dev` fail or behave unexpectedly:

- **Relation ambiguity** — every model pair with more than one possible relation path is explicitly named (`InquiryBuyer`, `ServiceRequestCustomer`). Every other relation is a single unambiguous path. No ambiguous-relation errors expected.
- **Native array support** — `ProviderProfile.categories ServiceCategory[]` requires the `postgresql` provider specifically (not `mysql`/`sqlite`) — confirmed the datasource block is `postgresql`.
- **BigInt columns** (`priceNaira`, `creditBalanceNaira`, `commissionOwedNaira`, `amountNaira`, offering/request prices, project quote totals, milestone amounts, recurring per-visit prices and occurrence commission fields) all map cleanly to Postgres `BIGINT` — no precision concerns Prisma can't express.
- **Delete behavior** — required relations retain Prisma's default restrictive behavior unless explicitly configured. `SavedSearch.user` uses `onDelete: Cascade` because saved searches are user-owned preferences and should not block deletion of a test account; the platform's real account-deletion flow remains soft-deactivation and does not hard-delete users.
- **Composite key** (`SavedListing`), version uniqueness (`ServiceQuote.requestId + version`, `RecurringAgreement.requestId + version`), scheduled-visit uniqueness (`ServiceOccurrence.agreementId + scheduledAt`) and **unique constraint doubling as an index** (`PaymentTransaction.providerRef`) are standard Prisma patterns. `PaymentTransaction.serviceOccurrenceId` is an optional FK for per-visit commission ledger rows.

Nothing found that should block a clean `migrate dev` run.

## The actual baseline generation (run this — not simulated, not summarized)

```bash
# 1. Bring up a disposable Postgres — same one docker-compose.yml already
#    defines for local dev, nothing new to configure.
POSTGRES_PORT=55432 docker compose -p ultra-migration-verify up -d postgres
POSTGRES_PORT=55432 docker compose -p ultra-migration-verify exec postgres pg_isready -U ultra   # wait for "accepting connections"

# 2. Only after confirming that no Stage 08/09 migration has been applied
#    to any database, remove those two partial migration directories. The
#    baseline generator refuses to run while another migration directory exists.
bash scripts/generate-migration-baseline.sh

# 3. Apply the committed baseline to the empty database and check status.
DATABASE_URL="postgresql://ultra:ultra_dev_password@localhost:55432/ultra_dev" \
  pnpm --filter @ultra/db exec prisma migrate deploy
DATABASE_URL="postgresql://ultra:ultra_dev_password@localhost:55432/ultra_dev" \
  pnpm --filter @ultra/db exec prisma migrate status
```

Commit the resulting `packages/db/prisma/migrations/` directory. That directory *is* the migration history — everything downstream (staging, production, every future migration) depends on this first one being right.

## Test on an empty database

Covered by step 3 above — `migrate deploy` against a fresh `ultra_dev` database with no prior schema is the empty-database test. Run the shadow-database drift check in `scripts/verify-migration.sh` as well.

## Test on a seeded database

```bash
DATABASE_URL="postgresql://ultra:ultra_dev_password@localhost:55432/ultra_dev" \
  pnpm db:seed

# Then re-run the app's actual queries against it — the real test isn't the
# seed script exiting 0, it's the app working against seeded data:
pnpm dev:web
# → visit /services (Phase 2 provider search) and / (Phase 1 listing search),
#   confirm both return the seeded rows without error.
```

## Rollback / recovery procedure

Prisma does not generate automatic "down" migrations — this is a real gap to have an explicit answer for, not an oversight to paper over. Two distinct scenarios, two different answers:

**A migration fails partway through `migrate deploy` in staging/production** (a broken migration file, a constraint violation against existing data): `prisma migrate deploy` runs each migration in its own transaction where the database supports it (Postgres does), so a failed migration rolls back automatically and the database is left in its prior, consistent state. The fix is to correct the migration file and redeploy — not to hand-edit the database, and not to delete/renumber the failed migration file (that breaks the history for every other environment that already saw it).

**A migration succeeded but the resulting schema/behavior is wrong and needs to be undone**: write and apply a new, forward migration that reverses the change (e.g., a migration that drops the column the previous one added), the same way you'd fix any other bug — never edit or delete a migration that's already been applied anywhere. If the bad migration already corrupted data (not just schema), restore from the PITR backup per `docs/OPERATIONS.md`'s backup section instead of trying to hand-repair it — this is exactly the scenario that section's "practice a restore before you need it for real" advice is for.

## Production migration command — confirmed

Already documented in `docs/DEPLOYMENT.md`, restated here since Sprint 1 explicitly asks to confirm it:

```bash
DATABASE_URL="<production-url>" pnpm --filter @ultra/db exec prisma migrate deploy
```

**Never `prisma migrate dev` outside local development** — `migrate dev` can prompt for a destructive reset if it detects drift; `migrate deploy` only ever applies pending migrations and refuses to do anything else. This distinction is the whole reason two separate commands exist.

## Indexes — confirmed against the Readiness checklist

All present as of this session's schema changes (see `EXECUTION_PLAN.md` Sprint 1): listing status/location/type/price, realtor verification status, inquiry ownership (`buyerId`, `listingId`), service request status, payment reference (`providerRef`, unique), notification read state (`[userId, readAt]`), photo fingerprint (`ListingPhoto.contentHash`), project quote/milestone ownership, recurring agreement status/owner, recurring occurrence status, and customer-preferred versus provider-confirmed service appointment timestamps.


**Safety note:** `scripts/verify-migration.sh` uses a dedicated Compose project name and host port `55432`, and its cleanup removes only that isolated project and volume. Do not replace these commands with an unqualified `docker compose down -v`, which could delete the normal development database volume.


## Migration-history safety gate (2026-11-26)

The repository currently contains the Stage 08 and Stage 09 migration folders but no initial baseline. Do not generate a baseline alongside them: the baseline is derived from the current schema and already includes their objects, so replaying all three can fail with duplicate objects. Before removing or squashing either Stage migration, inspect `_prisma_migrations` in every database that may have received a deployment (development, staging and production) and retain the output as release evidence. If any database has applied either migration, do not delete or rewrite it; prepare a forward-compatible reconciliation plan. If none has applied them, obtain owner confirmation and then replace the two partial folders with the generated full baseline.

The baseline generator now refuses to run while any other migration directory exists. This is intentional protection, not a failed build step. The current ZIP contains no Git metadata, and this workspace has no connected repository/database credentials, so deployment history cannot be verified from this package alone.


## Baseline replacement status (2026-11-29)

The working copy now contains only `20261123230233_init` as the migration baseline. The previously supplied Stage 08/09 migration directories were removed from this working copy because the owner verified that neither was applied to local `ultra_dev`. The baseline SQL was supplied from that environment and retained unchanged.

Before treating D1 as complete, run the Prisma checksum comparison and `pnpm verify:migration` against a disposable empty PostgreSQL database, then run `pnpm db:seed` and `pnpm prisma migrate status` against the intended local database. Verify staging and production independently before deploying this migration history there.


## Stage 17 — Home Services final-price confirmation

Migration `20261129120000_home_services_price_confirmation` adds customer final-price confirmation and dispute-resolution state to service requests and recurring occurrences. Apply it with `prisma migrate deploy`; do not use `db push`. The migration is additive and leaves existing rows at `NOT_PROPOSED`, so previously completed service rows and their historical commission ledger entries are not rewritten.

## Stage 18 — buyer support PDF attachment

Migration `20261129190000_support_pdf_attachment` adds optional private-object metadata to `SupportTicket`. Buyer support PDFs are presigned into the separate private R2 bucket, with a 10MB maximum. Admins receive a five-minute signed read URL through the admin-only support router. Apply with `pnpm --filter @ultra/db exec prisma migrate deploy`; do not use `db push`. Verify the private bucket is configured before enabling the attachment control in a deployed environment.

Migration `20261129180000_home_services_price_followup` (applies before the support PDF migration) adds the automatic-confirmation state for unanswered Home Services final prices: three enum values, reminder columns, and direct `SupportTicket.serviceRequestId` / `serviceOccurrenceId` links (with a back-fill of any Stage 17 dispute tickets). Set `EXPECTED_MIGRATION` to the newest folder name (`node scripts/latest-migration.mjs`) so `/api/health/deep` can detect an unmigrated deployment.

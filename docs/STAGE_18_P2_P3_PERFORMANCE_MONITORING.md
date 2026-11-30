# Stage 18 — P2 image performance and P3 monitoring

## P2 — image loading refinements

- Listing cards use lazy loading, async decoding, and explicit 640×360 intrinsic dimensions to reduce layout shift.
- Listing detail hero image declares 1280×720 dimensions, async decoding and high fetch priority; gallery thumbnails use lazy loading and intrinsic dimensions.
- No thumbnail-variant migration was added: the required staging measurement has not yet been run, so generating duplicate media variants would be premature.

### Required staging measurement

Measure `/search` with 20 real listings on Lighthouse Slow 4G and a mid-range Android device. Record total first-screen image bytes and LCP. Targets: first-screen image bytes below 2.5 MB and LCP below 4 seconds. If either target misses, implement the separately reviewed 480px thumbnail variant and `ListingPhoto.thumbUrl` migration.

## P3 — deep health

- Existing public `/api/health` remains shallow and checks database reachability only.
- New `/api/health/deep` requires `Authorization: Bearer <HEALTHCHECK_SECRET>` (falls back to `CRON_SECRET`) and checks database connectivity, Prisma migration state, Redis PING and private R2 bucket access. Migration state is `ok` only when nothing is stuck and, if `EXPECTED_MIGRATION` is set (from `node scripts/latest-migration.mjs`), that migration has been applied; otherwise it reports `pending`. Without `EXPECTED_MIGRATION` it cannot detect an unmigrated deploy. A missing `REDIS_URL` counts as degraded in production only. The bucket probe uses `HeadBucket`; the R2 token needs permission for it.
- Response contains only dependency status, migration name is intentionally not returned, and no secrets or customer data are exposed.
- Configure uptime checks every 1–5 minutes against the deep endpoint. Route alerts to the named on-call owner via the organization's monitored alert channel.
- Sentry web/API/mobile release tags should use the deployed git commit; configure production error-rate, webhook-failure, sign-in and SMS delivery alerts.
- PostHog funnels: sign-in; listing create→submit→approve; inquiry→reply; inspection requested→confirmed; service request→quote→accept→complete.

### Still required

- Add `HEALTHCHECK_SECRET` to staging and production secret stores.
- Configure the uptime provider and named on-call alert recipient.
- Deliberately interrupt Redis and private R2 access in staging and prove the endpoint reports degraded and the on-call recipient is alerted within five minutes.
- Run the image budget measurement; static attributes alone do not prove LCP or byte-budget acceptance.

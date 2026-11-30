/**
 * Pure helpers behind GET /api/health/deep, kept out of the route so the
 * decisions can be unit tested without a database.
 */

export interface MigrationRow {
  migration_name: string;
  finished_at: Date | null;
  rolled_back_at: Date | null;
}

export type MigrationStatus = "ok" | "pending" | "failed" | "missing";

/**
 * Decide whether the database schema is where this deployment expects it.
 *
 *   failed  - a migration started and neither finished nor rolled back
 *   missing - nothing has been applied at all
 *   pending - EXPECTED_MIGRATION is set and has not been applied
 *   ok      - otherwise
 *
 * Without EXPECTED_MIGRATION the check can only prove "something applied and
 * nothing is stuck"; a deploy that shipped a new migration folder but never
 * ran `prisma migrate deploy` is invisible. Set it from the repository
 * (scripts/latest-migration.mjs) at build or deploy time.
 */
export function evaluateMigrations(rows: MigrationRow[], expected?: string | null): MigrationStatus {
  if (rows.some((row) => !row.finished_at && !row.rolled_back_at)) return "failed";
  const applied = rows.filter((row) => row.finished_at && !row.rolled_back_at);
  if (applied.length === 0) return "missing";
  const wanted = expected?.trim();
  if (wanted && !applied.some((row) => row.migration_name === wanted)) return "pending";
  return "ok";
}

const FAILING = new Set(["failed", "missing", "pending"]);

/**
 * Overall status. A dependency that is simply not configured is only a
 * problem in production, so local and preview environments are not paged.
 */
export function summariseHealth(checks: Record<string, string>, opts: { production: boolean }): "ok" | "degraded" {
  const failing = Object.values(checks).some((value) => FAILING.has(value) || (opts.production && value === "not_configured"));
  return failing ? "degraded" : "ok";
}

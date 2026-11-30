import { NextRequest, NextResponse } from "next/server";
import Redis from "ioredis";
import { db } from "@ultra/db";
import { checkPrivateStorageBucket } from "@ultra/api/src/lib/storage";
import { evaluateMigrations, summariseHealth, type MigrationRow } from "@ultra/api/src/lib/deepHealth";
import { secretsMatch } from "@ultra/api/src/lib/secureCompare";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const secret = process.env.HEALTHCHECK_SECRET || process.env.CRON_SECRET;
  // Constant-time comparison: response time must not reveal how much of a guessed secret was right.
  if (!secret || !secretsMatch(request.headers.get("authorization"), `Bearer ${secret}`)) {
    return NextResponse.json({ status: "unauthorized" }, { status: 401 });
  }

  const checks: Record<string, string> = {};
  try {
    await db.$queryRaw`SELECT 1`;
    checks.database = "ok";
    const rows = await db.$queryRaw<MigrationRow[]>`SELECT migration_name, finished_at, rolled_back_at FROM "_prisma_migrations"`;
    checks.migrations = evaluateMigrations(rows, process.env.EXPECTED_MIGRATION);
  } catch { checks.database = "failed"; checks.migrations = "failed"; }

  if (process.env.REDIS_URL) {
    const client = new Redis(process.env.REDIS_URL, { connectTimeout: 1500, maxRetriesPerRequest: 1, retryStrategy: () => null, lazyConnect: true });
    try {
      await client.connect();
      await client.ping();
      checks.redis = "ok";
    } catch { checks.redis = "failed"; }
    finally { client.disconnect(); }
  } else checks.redis = "not_configured";

  try { await checkPrivateStorageBucket(); checks.privateStorage = "ok"; }
  catch { checks.privateStorage = "failed"; }

  const status = summariseHealth(checks, { production: process.env.NODE_ENV === "production" });
  return NextResponse.json({ status, checks, timestamp: new Date().toISOString() }, { status: status === "ok" ? 200 : 503 });
}

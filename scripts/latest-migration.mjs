#!/usr/bin/env node
// Prints the name of the newest Prisma migration folder. Use it to set
// EXPECTED_MIGRATION at build/deploy time so /api/health/deep can tell when a
// deployment is running against a database that has not been migrated.
//   export EXPECTED_MIGRATION="$(node scripts/latest-migration.mjs)"
import { readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "packages", "db", "prisma", "migrations");
const names = readdirSync(dir).filter((name) => statSync(join(dir, name)).isDirectory()).sort();
if (names.length === 0) {
  console.error("No migrations found in " + dir);
  process.exit(1);
}
console.log(names[names.length - 1]);

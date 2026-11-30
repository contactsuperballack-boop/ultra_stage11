import test from "node:test";
import assert from "node:assert/strict";
import { evaluateMigrations, summariseHealth, type MigrationRow } from "../../src/lib/deepHealth";

const done = (name: string): MigrationRow => ({ migration_name: name, finished_at: new Date("2026-11-29T10:00:00Z"), rolled_back_at: null });

test("a fully applied history is ok", () => {
  assert.equal(evaluateMigrations([done("a_init"), done("b_next")]), "ok");
});

test("an empty history is missing", () => {
  assert.equal(evaluateMigrations([]), "missing");
});

test("a migration that started but never finished is failed", () => {
  assert.equal(evaluateMigrations([done("a_init"), { migration_name: "b_next", finished_at: null, rolled_back_at: null }]), "failed");
});

test("a rolled-back attempt that was later re-applied is ok", () => {
  assert.equal(evaluateMigrations([{ migration_name: "b_next", finished_at: null, rolled_back_at: new Date() }, done("a_init"), done("b_next")]), "ok");
});

test("an expected migration that has not been applied is pending, an applied one is ok", () => {
  assert.equal(evaluateMigrations([done("a_init")], "b_next"), "pending");
  assert.equal(evaluateMigrations([done("a_init"), done("b_next")], "b_next"), "ok");
  assert.equal(evaluateMigrations([done("a_init")], "  "), "ok");
});

test("a rolled-back expected migration does not count as applied", () => {
  assert.equal(evaluateMigrations([done("a_init"), { migration_name: "b_next", finished_at: new Date(), rolled_back_at: new Date() }], "b_next"), "pending");
});

test("failing checks degrade the status; not_configured only matters in production", () => {
  assert.equal(summariseHealth({ database: "ok", migrations: "ok", redis: "ok", privateStorage: "ok" }, { production: true }), "ok");
  assert.equal(summariseHealth({ database: "ok", migrations: "pending", redis: "ok", privateStorage: "ok" }, { production: false }), "degraded");
  assert.equal(summariseHealth({ database: "ok", migrations: "ok", redis: "failed", privateStorage: "ok" }, { production: false }), "degraded");
  assert.equal(summariseHealth({ database: "ok", migrations: "ok", redis: "not_configured", privateStorage: "ok" }, { production: false }), "ok");
  assert.equal(summariseHealth({ database: "ok", migrations: "ok", redis: "not_configured", privateStorage: "ok" }, { production: true }), "degraded");
});

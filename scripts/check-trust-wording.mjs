import fs from "node:fs";
import path from "node:path";
import { findViolations } from "./trust-wording-patterns.mjs";

const roots = ["apps/web/app", "apps/web/components", "apps/web/lib", "apps/mobile/src"];
const extensions = new Set([".ts", ".tsx", ".js", ".jsx"]);
const allowlist = JSON.parse(fs.readFileSync("scripts/trust-wording-allowlist.json", "utf8"));

function filesUnder(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? filesUnder(full) : extensions.has(path.extname(entry.name)) ? [full] : [];
  });
}

const violations = roots
  .flatMap(filesUnder)
  .flatMap((file) => findViolations(fs.readFileSync(file, "utf8"), file.replaceAll(path.sep, "/"), allowlist));

if (violations.length) {
  console.error("Trust wording guardrail failed:");
  for (const violation of violations) console.error(` - ${violation}`);
  process.exit(1);
}
console.log("Trust wording guardrail passed.");

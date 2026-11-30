import test from "node:test";
import assert from "node:assert/strict";
import { findViolations } from "./trust-wording-patterns.mjs";

const allow = { approvedBrandPhrases: [{ phrase: "Verified Property Marketplace", files: ["apps/web/app/layout.tsx"] }] };
const check = (text, file = "apps/web/app/page.tsx") => findViolations(`const x = "${text}";`, file, allow);

test("flags claims that sound like a guarantee or endorsement", () => {
  for (const text of [
    "The trusted marketplace", "Fully verified realtors", "100% verified", "Guaranteed returns", "Certified agents",
    "Verified homes for sale", "Verified land in Abuja", "Latest verified listings", "Verified realtor", "Verified provider",
    "Verified only", "Verified by ULTRA", "Verified & Recommended", "Verified and recommended", "AGIS verified", "Title cleared", "Cadastral clearance",
  ]) {
    assert.ok(check(text).length > 0, `should flag: ${text}`);
  }
});

test("allows the honest wording the product uses", () => {
  for (const text of [
    "Reviewed homes for sale in Abuja", "Identity reviewed", "Identity-reviewed realtors only", "Reviewed by ULTRA",
    "Phone number verified and ID reviewed", "Credits are supplied by the realtor and aren't independently verified by ULTRA.",
    "Requires an approved provider account.", "Provider reviewed by ULTRA",
  ]) {
    assert.deepEqual(check(text), [], `should allow: ${text}`);
  }
});

test("identifiers and comments are not user-facing text", () => {
  assert.deepEqual(findViolations("const verifiedOnly = true; // trusted by the team\n/* verified homes */", "apps/web/app/page.tsx", allow), []);
});

test("the brand phrase is allowed only in the approved file", () => {
  assert.deepEqual(check("ULTRA — Verified Property Marketplace", "apps/web/app/layout.tsx"), []);
  assert.ok(check("ULTRA — Verified Property Marketplace", "apps/web/app/page.tsx").length > 0);
});

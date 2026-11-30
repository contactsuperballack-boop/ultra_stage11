import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { PUBLIC_REALTOR_PROFILE_SELECT, PUBLIC_PROVIDER_PROFILE_SELECT } from "../../src/lib/safeProjections";

describe("public profile projections", () => {
  test("realtor projection does not expose ratings", () => {
    assert.equal(Object.hasOwn(PUBLIC_REALTOR_PROFILE_SELECT, "rating"), false);
  });

  test("provider projection does not expose ratings", () => {
    assert.equal(Object.hasOwn(PUBLIC_PROVIDER_PROFILE_SELECT, "rating"), false);
  });
});

import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Constant-time comparison of two secrets (for example a bearer token against
 * the configured value). Both sides are hashed first so their lengths are
 * equal and the comparison time does not reveal where they differ. Empty or
 * missing values never match.
 */
export function secretsMatch(provided: string | null | undefined, expected: string | null | undefined): boolean {
  if (typeof provided !== "string" || typeof expected !== "string" || expected.length === 0) return false;
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

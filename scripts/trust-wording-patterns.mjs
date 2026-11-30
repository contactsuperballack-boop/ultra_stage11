// The rules behind the trust-wording guardrail. The platform REVIEWS identities and listings; it does not
// guarantee them. Anything that sounds like a guarantee, an endorsement or independent verification is
// listed here so CI fails when it creeps back in. Kept in its own module so the rules can be unit tested.

export const patterns = [
  { label: "trusted", regex: /\btrusted\b/i },
  { label: "fully verified", regex: /\bfully\s+verified\b/i },
  { label: "100% verified", regex: /\b100\s*%\s*verified\b/i },
  { label: "guaranteed", regex: /\bguaranteed\b/i },
  { label: "certified", regex: /\bcertified\b/i },
  // "Verified homes", "verified land", "verified realtor", "verified provider"... : say "reviewed" instead.
  { label: "verified + listing/realtor noun", regex: /\bverified\s+(homes?|land|listings?|rentals?|properties|property|plots?|providers?|realtors?|real\s+estate)\b/i },
  { label: "verified only (filter label)", regex: /\bverified\s+only\b/i },
  // Allowed inside an honest disclaimer: "not verified by ULTRA", "aren't independently verified by ULTRA".
  { label: "verified by ULTRA", regex: /(?<!\bnot\s)(?<!n't\s)(?<!independently\s)\bverified\s+by\s+ultra\b/i },
  { label: "verified & recommended", regex: /\bverified\s*(&|and)\s*recommended\b/i },
  // Claims about land title or registry clearance that the platform does not independently check.
  { label: "title/registry clearance claim", regex: /\b(title|agis|cadastral)\s+(verified|cleared|clearance)\b/i },
  { label: "unapproved brand phrase", regex: /\bverified\s+property\s+marketplace\b/i },
];

/** Removes block and full-line comments so notes to developers don't count as user-facing text. */
export function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    // A `//` comment starts after whitespace; URLs such as https://example.com have no whitespace before the slashes.
    .replace(/(^|\s)\/\/[^\n]*/g, "$1");
}

/** Returns human-readable violations for one file's source. `relativePath` uses forward slashes. */
export function findViolations(source, relativePath, allowlist) {
  const violations = [];
  let text = stripComments(source);
  // The approved brand phrase is removed first (in its approved files only) so it isn't also reported as "verified + noun".
  for (const entry of allowlist.approvedBrandPhrases) {
    if (entry.files.includes(relativePath)) text = text.replace(new RegExp(entry.phrase.replace(/\s+/g, "\\s+"), "gi"), "");
  }
  for (const pattern of patterns) {
    const matches = [...text.matchAll(new RegExp(pattern.regex.source, "gi"))];
    if (!matches.length) continue;
    violations.push(`${relativePath}: unsupported claim phrase “${matches[0][0]}” (${pattern.label})`);
  }
  return violations;
}

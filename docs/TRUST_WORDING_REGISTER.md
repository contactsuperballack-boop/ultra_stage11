# ULTRA Trust Wording Register

Status: implementation register; owner sign-off remains required before pilot release.

| Surface / file | Existing or approved wording | Actual check represented | Decision / replacement | Owner status |
|---|---|---|---|---|
| Web metadata — `apps/web/app/layout.tsx` | **Verified Property Marketplace** | Brand positioning only; not a claim that ULTRA independently confirms title | Retain exact phrase as the approved brand line; guardrail allowlist is restricted to this file | Owner-approved |
| Realtor identity badge — `apps/web/components/VerificationBadges.tsx` | `VERIFIED REALTOR` legacy wording | Phone number and government-issued ID reviewed by ULTRA | Use compact **VR** monogram with a blue checkmark; tooltip explains the limited identity review | Owner-approved |
| Web listing card — `apps/web/components/ListingCard.tsx` | Realtor identity label | Identity review only | Use compact **VR** monogram with a blue checkmark; tooltip explains the limited identity review | Owner-approved |
| Mobile listing/search surfaces — `apps/mobile/src/screens/ListingDetailScreen.tsx`, `SearchScreen.tsx` | Realtor identity label | Identity review only | Use compact **VR** monogram with a blue checkmark; tooltip explains the limited identity review | Owner-approved |
| Listing review badges — `apps/web/components/VerificationBadges.tsx` | Listing reviewed / evidence reviewed | Admin review of supplied listing information and evidence; not independent registry/title confirmation | Retain qualified “reviewed” wording and explanatory tooltip | Implemented; owner sign-off pending |
| Search and homepage listing sections | Latest reviewed listings | Listing review status | Use “reviewed”, not “verified” | Implemented |
| Public realtor/provider profiles | Verification status and review badges | Identity/business review fields only | Do not imply title clearance, endorsement, or guaranteed outcome | Implemented |

## Guardrail

`scripts/check-trust-wording.mjs` scans web app routes, components, shared web presentation helpers, and mobile source. The exact brand phrase is allowlisted only in `apps/web/app/layout.tsx`. The test suite checks both prohibited claims and the narrow brand exception. CI runs the tests and repository scan.

## Owner sign-off still required

The register must be reviewed and signed by the product owner before pilot release. This register does not represent independent title verification or legal approval.

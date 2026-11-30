# Stage 17 — O4 Home Services final-price confirmation

## Implemented in source

- Provider completion now submits a proposed final price; it no longer completes the request or accrues commission.
- Customer confirmation atomically records the confirmed amount, marks the service request complete, increments provider commission owed, and writes one internal-ledger commission transaction.
- Customer disputes mark the price as DISPUTED and open a HIGH-priority HOME_SERVICES support ticket. No commission is accrued while disputed.
- Installation projects retain the requirement that every milestone is approved before a final price can be proposed.
- Recurring visits use the same proposal/confirmation gate and accrue commission only after customer confirmation.
- A migration adds explicit proposal, confirmation, timestamp, confirming-customer and dispute-reason fields to ServiceRequest and ServiceOccurrence.

## API additions

- `serviceRequests.complete` — provider submits final price for customer review.
- `serviceRequests.confirmFinalPrice` — customer confirms and commission accrues atomically.
- `serviceRequests.disputeFinalPrice` — customer opens a high-priority support ticket; commission remains unbilled.
- `serviceRequests.completeOccurrence` — provider submits recurring-visit price.
- `serviceRequests.confirmOccurrenceFinalPrice` — customer confirms recurring-visit price and commission accrues.
- `serviceRequests.disputeOccurrenceFinalPrice` — customer opens a support ticket for a recurring visit dispute.
- `serviceRequests.adminResolveFinalPrice` — admin resolves the disputed amount, support ticket, commission ledger and audit record in one transaction.

## Important outstanding work

- An admin API action `serviceRequests.adminResolveFinalPrice` resolves disputed requests or recurring visits, records the final amount and commission atomically, with a distinct admin-resolution status and admin actor/timestamp, resolves the support ticket, and writes an `AdminAuditLog` record. An admin-facing UI for this action remains outstanding. Do not resolve disputes with manual database edits.
- Web customer/provider screens now expose final-price proposal, confirmation and dispute actions. Mobile parity remains outstanding.
- Integration and end-to-end tests for request, project, recurring and dispute flows still need execution after the migration is deployed.
- Run Prisma generation, migration deployment, typecheck and integration tests in a dependency-enabled environment.
- Original Stage 17 gate: Home Services remained feature-flagged off pending staging activation. Owner superseded that default on 2026-11-29 and approved enablement for the supervised MVP pilot; see `docs/DEPLOYMENT.md` and Stage 18. External deployment variables still require an operator to set both API and web flags.

## Financial invariant

`commissionBilled` may become true only in the same database transaction that marks the customer-confirmed final price and creates the unique commission ledger transaction. Provider-submitted prices alone never create commission debt.

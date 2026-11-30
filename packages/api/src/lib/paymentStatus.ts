// Pure rules about how a gateway's view of a payment maps onto our ledger.
// Kept free of database and network code so it can be unit tested directly.

/**
 * Note written when the gateway itself reports a failed charge. A failure with
 * this exact note is NOT final: a customer can retry the same checkout, so a
 * later success for the same reference must still be credited. Mismatch and
 * review notes are different strings and stay final.
 */
export const GATEWAY_FAILURE_NOTE = "Paystack reported that this charge failed.";

/** An abandoned checkout is left alone for this long before it is closed out (and can still be reopened). */
export const ABANDONED_EXPIRY_MS = 24 * 60 * 60 * 1000;

/** Automatic reconciliation only looks at payments created within this window; older ones need a person. */
export const RECONCILE_WINDOW_MS = 72 * 60 * 60 * 1000;

export type GatewayStatusKind = "success" | "failed" | "waiting";

/** Only an explicit success or failure is acted on. Abandoned, pending or anything unrecognised means "wait and look again". */
export function classifyGatewayStatus(status: string): GatewayStatusKind {
  if (status === "success") return "success";
  if (status === "failed") return "failed";
  return "waiting";
}

/** True for a row that failed only because the gateway said so, which a later success may reopen. */
export function isReopenableFailure(row: { status: string; note?: string | null }): boolean {
  return row.status === "FAILED" && row.note === GATEWAY_FAILURE_NOTE;
}

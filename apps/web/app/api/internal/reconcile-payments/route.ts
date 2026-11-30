import { NextRequest, NextResponse } from "next/server";
import { db } from "@ultra/db";
import { reconcilePendingPayments, reportError, secretsMatch, verifyTransaction } from "@ultra/api";

export async function POST(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  // Constant-time comparison: the response time must not reveal how much of a guessed secret was right.
  if (!secret || !secretsMatch(req.headers.get("authorization"), `Bearer ${secret}`)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await reconcilePendingPayments(db, verifyTransaction);
    // One failed lookup does not stop the batch, but it must still reach a person.
    for (const failure of result.errors) {
      reportError(new Error(failure.message), { route: "/api/internal/reconcile-payments", event: "payment_reconciliation_item_failed", reference: failure.reference });
    }
    return NextResponse.json({ ok: result.errors.length === 0, checked: result.checked, expired: result.expired, errorCount: result.errors.length, outcomes: result.outcomes });
  } catch (error) {
    reportError(error, { route: "/api/internal/reconcile-payments", event: "payment_reconciliation_failed" });
    return NextResponse.json({ error: "Payment reconciliation failed" }, { status: 500 });
  }
}

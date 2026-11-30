import { NextRequest, NextResponse } from "next/server";
import { db } from "@ultra/db";
import { processPendingServicePrices, reportError, secretsMatch } from "@ultra/api";

export async function POST(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !secretsMatch(req.headers.get("authorization"), `Bearer ${secret}`)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await processPendingServicePrices(db);
    // One failed item does not stop the batch, but it must still reach a person.
    for (const failure of result.errors) {
      reportError(new Error(failure.message), { route: "/api/internal/service-price-followup", event: "service_price_followup_item_failed", kind: failure.kind, id: failure.id });
    }
    return NextResponse.json({ ok: result.errors.length === 0, autoConfirmed: result.autoConfirmed, reminded: result.reminded, skipped: result.skipped, errorCount: result.errors.length });
  } catch (error) {
    reportError(error, { route: "/api/internal/service-price-followup", event: "service_price_followup_failed" });
    return NextResponse.json({ error: "Service price follow-up failed" }, { status: 500 });
  }
}

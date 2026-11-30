import { NextRequest, NextResponse } from "next/server";
import { db } from "@ultra/db";
import { processPaystackEvent, reportError, verifyWebhookSignature, type PaystackWebhookEvent } from "@ultra/api";

/** Paystack is authoritative; all permanent outcomes are acknowledged with HTTP 200. */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  if (!verifyWebhookSignature(rawBody, req.headers.get("x-paystack-signature"))) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let event: unknown;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  try {
    const webhookEvent = event as PaystackWebhookEvent;
    const outcome = await processPaystackEvent(db, webhookEvent);
    if (["unknownReference", "rejectedMismatch", "needsReview"].includes(outcome)) {
      reportError(new Error(`Paystack webhook requires attention: ${outcome}`), {
        route: "/api/webhooks/paystack",
        event: "payment_review_required",
        outcome,
        reference: webhookEvent.data?.reference,
        expectedCurrency: "NGN",
        receivedCurrency: webhookEvent.data?.currency,
        receivedAmountKobo: webhookEvent.data?.amount,
      });
    }
    return NextResponse.json({ received: true, outcome });
  } catch (error) {
    // Transient database errors throw and receive HTTP 500 so Paystack retries.
    reportError(error, { route: "/api/webhooks/paystack", event: "webhook_processing_failed" });
    return NextResponse.json({ error: "Webhook processing failed" }, { status: 500 });
  }
}

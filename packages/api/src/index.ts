export { appRouter, type AppRouter } from "./root";
export { createContext, type Context } from "./trpc";
export { verifyWebhookSignature, verifyTransaction, type PaystackVerifyResult } from "./lib/paystack";
export { reportError } from "./lib/sentry";

export { processPaystackEvent, reconcilePendingPayments, type PaystackWebhookOutcome, type PaystackWebhookEvent, type ReconcileResult } from "./lib/paystackWebhook";
export { classifyGatewayStatus, isReopenableFailure, GATEWAY_FAILURE_NOTE } from "./lib/paymentStatus";
export { secretsMatch } from "./lib/secureCompare";
export { evaluateMigrations, summariseHealth, type MigrationRow, type MigrationStatus } from "./lib/deepHealth";
export { processPendingServicePrices, type FollowUpResult, type FollowUpFailure } from "./lib/servicePriceFollowUp";

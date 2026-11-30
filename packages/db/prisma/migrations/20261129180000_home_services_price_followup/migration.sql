-- Stage 18: automatic follow-up for unanswered final prices, direct
-- ticket-to-job links for disputes, and the supporting indexes. Additive only.

ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'SERVICE_FINAL_PRICE_REMINDER';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'SERVICE_FINAL_PRICE_AUTO_CONFIRMED';
ALTER TYPE "ServicePriceConfirmationStatus" ADD VALUE IF NOT EXISTS 'AUTO_CONFIRMED';

ALTER TABLE "ServiceRequest" ADD COLUMN "finalPriceReminderSentAt" TIMESTAMP(3);
ALTER TABLE "ServiceOccurrence" ADD COLUMN "finalPriceReminderSentAt" TIMESTAMP(3);

ALTER TABLE "SupportTicket"
  ADD COLUMN "serviceRequestId" TEXT,
  ADD COLUMN "serviceOccurrenceId" TEXT;

-- Link any disputes opened before this migration (Stage 17 encoded the id in
-- the subject line). The EXISTS guards keep the foreign keys valid.
UPDATE "SupportTicket" AS t
SET "serviceRequestId" = substring(t."subject" FROM 'service ([A-Za-z0-9]+)$')
WHERE t."category" = 'HOME_SERVICES'
  AND t."subject" LIKE 'Disputed final price — service %'
  AND EXISTS (SELECT 1 FROM "ServiceRequest" r WHERE r."id" = substring(t."subject" FROM 'service ([A-Za-z0-9]+)$'));

UPDATE "SupportTicket" AS t
SET "serviceOccurrenceId" = substring(t."subject" FROM '— ([A-Za-z0-9]+)$')
WHERE t."category" = 'HOME_SERVICES'
  AND t."subject" LIKE 'Disputed recurring visit price — %'
  AND EXISTS (SELECT 1 FROM "ServiceOccurrence" o WHERE o."id" = substring(t."subject" FROM '— ([A-Za-z0-9]+)$'));

CREATE INDEX "SupportTicket_serviceRequestId_idx" ON "SupportTicket"("serviceRequestId");
CREATE INDEX "SupportTicket_serviceOccurrenceId_idx" ON "SupportTicket"("serviceOccurrenceId");
CREATE INDEX "ServiceRequest_finalPriceStatus_finalPriceProposedAt_idx" ON "ServiceRequest"("finalPriceStatus", "finalPriceProposedAt");
CREATE INDEX "ServiceOccurrence_finalPriceStatus_finalPriceProposedAt_idx" ON "ServiceOccurrence"("finalPriceStatus", "finalPriceProposedAt");

ALTER TABLE "SupportTicket" ADD CONSTRAINT "SupportTicket_serviceRequestId_fkey" FOREIGN KEY ("serviceRequestId") REFERENCES "ServiceRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SupportTicket" ADD CONSTRAINT "SupportTicket_serviceOccurrenceId_fkey" FOREIGN KEY ("serviceOccurrenceId") REFERENCES "ServiceOccurrence"("id") ON DELETE SET NULL ON UPDATE CASCADE;

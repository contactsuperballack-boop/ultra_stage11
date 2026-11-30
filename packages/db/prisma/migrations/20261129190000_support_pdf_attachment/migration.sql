-- Optional private PDF evidence for buyer support requests.
ALTER TABLE "SupportTicket"
  ADD COLUMN "attachmentKey" TEXT,
  ADD COLUMN "attachmentName" VARCHAR(255),
  ADD COLUMN "attachmentSize" INTEGER;

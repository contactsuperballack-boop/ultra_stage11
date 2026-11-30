ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'SERVICE_FINAL_PRICE_CONFIRMATION';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'SERVICE_PRICE_DISPUTED';

CREATE TYPE "ServicePriceConfirmationStatus" AS ENUM ('NOT_PROPOSED', 'PENDING_CUSTOMER', 'CONFIRMED', 'DISPUTED', 'RESOLVED_BY_ADMIN');

ALTER TABLE "ServiceRequest"
  ADD COLUMN "finalPriceStatus" "ServicePriceConfirmationStatus" NOT NULL DEFAULT 'NOT_PROPOSED',
  ADD COLUMN "finalPriceProposedNaira" BIGINT,
  ADD COLUMN "finalPriceConfirmedNaira" BIGINT,
  ADD COLUMN "finalPriceResolvedNaira" BIGINT,
  ADD COLUMN "finalPriceProposedAt" TIMESTAMP(3),
  ADD COLUMN "finalPriceConfirmedAt" TIMESTAMP(3),
  ADD COLUMN "finalPriceConfirmedByCustomerId" TEXT,
  ADD COLUMN "finalPriceDisputeReason" TEXT,
  ADD COLUMN "finalPriceResolvedByAdminId" TEXT,
  ADD COLUMN "finalPriceResolvedAt" TIMESTAMP(3);

ALTER TABLE "ServiceOccurrence"
  ADD COLUMN "finalPriceStatus" "ServicePriceConfirmationStatus" NOT NULL DEFAULT 'NOT_PROPOSED',
  ADD COLUMN "finalPriceProposedNaira" BIGINT,
  ADD COLUMN "finalPriceConfirmedNaira" BIGINT,
  ADD COLUMN "finalPriceResolvedNaira" BIGINT,
  ADD COLUMN "finalPriceProposedAt" TIMESTAMP(3),
  ADD COLUMN "finalPriceConfirmedAt" TIMESTAMP(3),
  ADD COLUMN "finalPriceConfirmedByCustomerId" TEXT,
  ADD COLUMN "finalPriceDisputeReason" TEXT,
  ADD COLUMN "finalPriceResolvedByAdminId" TEXT,
  ADD COLUMN "finalPriceResolvedAt" TIMESTAMP(3);

-- Add payment split + total amount columns to VoucherTransfer for owner-transfer payments
ALTER TABLE "VoucherTransfer"
  ADD COLUMN IF NOT EXISTS "pay_now"      DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "pay_later"    DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "pay_barter"   DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "total_amount" DOUBLE PRECISION NOT NULL DEFAULT 0;

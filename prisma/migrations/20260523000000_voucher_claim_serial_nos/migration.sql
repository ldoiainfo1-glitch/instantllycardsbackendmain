-- Add serial_nos array column to track allocated voucher serial numbers per claim
ALTER TABLE "VoucherClaim"
  ADD COLUMN IF NOT EXISTS "serial_nos" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];

-- Add booking_email column to vouchers
ALTER TABLE "Voucher" ADD COLUMN IF NOT EXISTS "booking_email" TEXT;

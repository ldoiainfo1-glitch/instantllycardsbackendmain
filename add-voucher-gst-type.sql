-- Add gst_type flag for vouchers (e.g. "including_gst" | "extra_gst")
ALTER TABLE "Voucher" ADD COLUMN IF NOT EXISTS "gst_type" TEXT;

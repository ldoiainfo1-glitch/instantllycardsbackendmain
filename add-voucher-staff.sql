CREATE TABLE IF NOT EXISTS "VoucherStaff" (
  "id"               SERIAL PRIMARY KEY,
  "voucher_id"       INTEGER NOT NULL REFERENCES "Voucher"("id") ON DELETE CASCADE,
  "user_id"          INTEGER NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "added_by"         INTEGER NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "role"             TEXT NOT NULL DEFAULT 'scanner',
  "assigned_address" TEXT,
  "created_at"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VoucherStaff_voucher_id_user_id_key" UNIQUE ("voucher_id", "user_id")
);

CREATE INDEX IF NOT EXISTS "VoucherStaff_voucher_id_idx" ON "VoucherStaff"("voucher_id");
CREATE INDEX IF NOT EXISTS "VoucherStaff_user_id_idx" ON "VoucherStaff"("user_id");

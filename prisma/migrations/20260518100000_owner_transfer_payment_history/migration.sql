-- Create OwnerTransferPayment table to log Razorpay payments made by recipients
-- to settle the pending (pay_later) portion of an owner-transfer voucher.
CREATE TABLE "OwnerTransferPayment" (
    "id" SERIAL NOT NULL,
    "transfer_id" INTEGER NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "paid_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "razorpay_order_id" TEXT NOT NULL,
    "razorpay_payment_id" TEXT NOT NULL,
    CONSTRAINT "OwnerTransferPayment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "OwnerTransferPayment_transfer_id_idx" ON "OwnerTransferPayment"("transfer_id");

ALTER TABLE "OwnerTransferPayment" ADD CONSTRAINT "OwnerTransferPayment_transfer_id_fkey"
    FOREIGN KEY ("transfer_id") REFERENCES "VoucherTransfer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

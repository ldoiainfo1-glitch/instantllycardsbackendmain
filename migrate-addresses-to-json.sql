-- Migrate addresses from text[] to jsonb array of {address, instagram} objects
-- Adds a new jsonb column, populates it from the old text[] column, then replaces it.

ALTER TABLE "Voucher" ADD COLUMN IF NOT EXISTS "addresses_new" JSONB NOT NULL DEFAULT '[]';

UPDATE "Voucher"
SET "addresses_new" = CASE
  WHEN array_length(addresses, 1) IS NULL OR array_length(addresses, 1) = 0
    THEN '[]'::jsonb
  ELSE (
    SELECT jsonb_agg(jsonb_build_object('address', addr, 'instagram', null))
    FROM unnest(addresses) AS addr
    WHERE addr IS NOT NULL AND addr <> ''
  )
END;

ALTER TABLE "Voucher" DROP COLUMN "addresses";
ALTER TABLE "Voucher" RENAME COLUMN "addresses_new" TO "addresses";

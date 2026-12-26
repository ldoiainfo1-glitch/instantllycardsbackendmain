-- Up to several business images per card; company_photo stays as the first one.
ALTER TABLE "BusinessCard" ADD COLUMN IF NOT EXISTS "company_photos" TEXT[] DEFAULT ARRAY[]::TEXT[];

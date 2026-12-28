-- Video and voice messages, and "last seen" for chat.
ALTER TYPE "MessageType" ADD VALUE IF NOT EXISTS 'video';
ALTER TYPE "MessageType" ADD VALUE IF NOT EXISTS 'audio';
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "last_seen_at" TIMESTAMP(3);

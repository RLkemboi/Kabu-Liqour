-- Accounts now follow Kabu Eats: Supabase holds passwords, access codes are scrypt hashes in env vars.
-- Safe here: nothing had been deployed when this was written.
-- AlterTable
ALTER TABLE "StoreSettings" DROP COLUMN "accessCodeHash";

-- AlterTable
ALTER TABLE "User" DROP COLUMN "passwordHash";

-- CreateTable
CREATE TABLE "LocalCredential" (
    "id" UUID NOT NULL,
    "phone" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LocalCredential_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "LocalCredential_phone_key" ON "LocalCredential"("phone");


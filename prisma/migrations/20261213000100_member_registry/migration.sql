ALTER TABLE "User"
  ADD COLUMN "birthYear" INTEGER,
  ADD COLUMN "registryRef" TEXT,
  ADD COLUMN "registryGender" TEXT;
CREATE UNIQUE INDEX "User_registryRef_key" ON "User"("registryRef");
CREATE TABLE "RegistryReview" (
  "ref" TEXT PRIMARY KEY,
  "name" TEXT NOT NULL,
  "birthYear" INTEGER,
  "gender" TEXT,
  "reason" TEXT NOT NULL
);

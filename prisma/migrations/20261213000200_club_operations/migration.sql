ALTER TABLE "Court" ADD COLUMN "peakRate" INTEGER, ADD COLUMN "peakFrom" INTEGER, ADD COLUMN "peakTo" INTEGER, ADD COLUMN "racketStock" INTEGER;
CREATE TABLE "ClubRecord" ("id" TEXT PRIMARY KEY, "kind" TEXT NOT NULL, "key" TEXT NOT NULL, "value" JSONB NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE UNIQUE INDEX "ClubRecord_kind_key_key" ON "ClubRecord"("kind","key");
CREATE UNIQUE INDEX "User_club_number" ON "User" (upper(trim("memberNumber"))) WHERE "membershipType"='MEMBER' AND "membershipStatus"='VERIFIED' AND trim("memberNumber") <> '';

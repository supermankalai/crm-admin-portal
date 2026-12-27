-- Biometric: enroll from the app and keep members out with a blocked device group
-- (docs/superpowers/specs/2026-12-27-biometric-enroll-block-design.md).

-- AlterEnum
ALTER TYPE "DeviceCommandKind" ADD VALUE 'ADD_USER';
ALTER TYPE "DeviceCommandKind" ADD VALUE 'ENROLL_FINGER';
ALTER TYPE "DeviceCommandKind" ADD VALUE 'BLOCK_USER';
ALTER TYPE "DeviceCommandKind" ADD VALUE 'UNBLOCK_USER';

ALTER TYPE "DeviceUserAccess" ADD VALUE 'BLOCKING';
ALTER TYPE "DeviceUserAccess" ADD VALUE 'BLOCKED';
ALTER TYPE "DeviceUserAccess" ADD VALUE 'UNBLOCKING';

-- CreateEnum
CREATE TYPE "MemberDoorAccess" AS ENUM ('AUTO', 'ALWAYS_ALLOW', 'BLOCKED');

-- AlterTable
ALTER TABLE "AccessDevice" ADD COLUMN "blockGroup" INTEGER,
ADD COLUMN "allowGroup" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "DeviceUser" ADD COLUMN "fingerIds" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
ADD COLUMN "grp" INTEGER,
ADD COLUMN "isAdmin" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "seenAt" TIMESTAMPTZ(3);

ALTER TABLE "DeviceCommand" ADD COLUMN "grp" INTEGER,
ADD COLUMN "fid" INTEGER;

ALTER TABLE "Member" ADD COLUMN "doorAccess" "MemberDoorAccess" NOT NULL DEFAULT 'AUTO',
ADD COLUMN "doorAccessNote" TEXT,
ADD COLUMN "doorAccessSetAt" TIMESTAMPTZ(3);

-- Value rules the app also checks.
ALTER TABLE "AccessDevice" ADD CONSTRAINT "AccessDevice_groups" CHECK (
  ("blockGroup" IS NULL OR "blockGroup" BETWEEN 1 AND 999)
  AND "allowGroup" BETWEEN 1 AND 999
  AND ("blockGroup" IS NULL OR "blockGroup" <> "allowGroup")
);
ALTER TABLE "DeviceCommand" ADD CONSTRAINT "DeviceCommand_slots" CHECK (
  ("fid" IS NULL OR "fid" BETWEEN 0 AND 9) AND ("grp" IS NULL OR "grp" BETWEEN 1 AND 999)
);
-- Finger slots only; never template data.
ALTER TABLE "DeviceUser" ADD CONSTRAINT "DeviceUser_fingers" CHECK ("fingerIds" <@ ARRAY[0,1,2,3,4,5,6,7,8,9]);
ALTER TABLE "Member" ADD CONSTRAINT "Member_door_note" CHECK ("doorAccessNote" IS NULL OR char_length("doorAccessNote") <= 200);

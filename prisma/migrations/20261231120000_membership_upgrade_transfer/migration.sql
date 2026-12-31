-- Upgrading a membership to a dearer plan, and transferring its days to another person.

-- CreateEnum
CREATE TYPE "MembershipEndReason" AS ENUM ('UPGRADED', 'TRANSFERRED');

-- AlterTable
ALTER TABLE "MembershipPlan" ADD COLUMN     "allowUpgrade" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "allowTransfer" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "transferFeeMinor" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "transferMinDaysLeft" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "maxTransfers" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "Membership" ADD COLUMN     "endReason" "MembershipEndReason",
ADD COLUMN     "changedFromId" TEXT,
ADD COLUMN     "transferCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "freezeDaysCarried" INTEGER NOT NULL DEFAULT 0;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_gymId_changedFromId_fkey" FOREIGN KEY ("gymId", "changedFromId") REFERENCES "Membership"("gymId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "MembershipPlan"
  ADD CONSTRAINT "MembershipPlan_transfer_rules" CHECK ("transferFeeMinor" >= 0 AND "transferMinDaysLeft" BETWEEN 0 AND 730 AND "maxTransfers" BETWEEN 0 AND 10);
ALTER TABLE "Membership"
  ADD CONSTRAINT "Membership_change_counts" CHECK ("transferCount" >= 0 AND "freezeDaysCarried" >= 0 AND ("changedFromId" IS NULL OR "changedFromId" <> id));

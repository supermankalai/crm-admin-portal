-- Upgrade ways: how the money paid for the old plan counts, chosen per plan.

-- CreateEnum
CREATE TYPE "UpgradeCredit" AS ENUM ('UNUSED_DAYS', 'FROM_START', 'FULL');

-- AlterTable
ALTER TABLE "MembershipPlan" ADD COLUMN     "upgradeCredits" "UpgradeCredit"[] DEFAULT ARRAY['UNUSED_DAYS', 'FROM_START']::"UpgradeCredit"[],
ADD COLUMN     "upgradeDefault" "UpgradeCredit" NOT NULL DEFAULT 'UNUSED_DAYS';

ALTER TABLE "MembershipPlan"
  ADD CONSTRAINT "MembershipPlan_upgrade_ways" CHECK ("upgradeCredits" IS NOT NULL AND cardinality("upgradeCredits") >= 1 AND "upgradeDefault" = ANY ("upgradeCredits"));

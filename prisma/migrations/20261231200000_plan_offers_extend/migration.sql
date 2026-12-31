-- Offers with extra time, custom extra time on a sale, and extending a membership.
-- CreateEnum
CREATE TYPE "ExtraUnit" AS ENUM ('DAYS', 'WEEKS', 'MONTHS');

-- CreateEnum
CREATE TYPE "OfferAudience" AS ENUM ('NEW_MEMBERS', 'RENEWALS', 'EXTENDING');

-- CreateEnum
CREATE TYPE "ExtensionKind" AS ENUM ('SALE', 'EXTEND');

-- AlterTable
ALTER TABLE "MembershipPlan" ADD COLUMN     "allowCustomExtend" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "extendMinMonthMinor" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Membership" ADD COLUMN     "bonusDays" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "PlanOffer" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "extraCount" INTEGER NOT NULL,
    "extraUnit" "ExtraUnit" NOT NULL,
    "extraPriceMinor" INTEGER NOT NULL DEFAULT 0,
    "audiences" "OfferAudience"[],
    "startsOn" DATE,
    "endsOn" DATE,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "deletedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PlanOffer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MembershipExtension" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "membershipId" TEXT NOT NULL,
    "offerId" TEXT,
    "kind" "ExtensionKind" NOT NULL,
    "days" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "priceMinor" INTEGER NOT NULL DEFAULT 0,
    "invoiceId" TEXT,
    "reason" TEXT,
    "belowMinimum" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MembershipExtension_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PlanOffer_gymId_planId_idx" ON "PlanOffer"("gymId", "planId");

-- CreateIndex
CREATE UNIQUE INDEX "PlanOffer_gymId_id_key" ON "PlanOffer"("gymId", "id");

-- CreateIndex
CREATE INDEX "MembershipExtension_gymId_membershipId_idx" ON "MembershipExtension"("gymId", "membershipId");

-- CreateIndex
CREATE INDEX "MembershipExtension_gymId_offerId_idx" ON "MembershipExtension"("gymId", "offerId");

-- AddForeignKey
ALTER TABLE "PlanOffer" ADD CONSTRAINT "PlanOffer_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanOffer" ADD CONSTRAINT "PlanOffer_gymId_planId_fkey" FOREIGN KEY ("gymId", "planId") REFERENCES "MembershipPlan"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MembershipExtension" ADD CONSTRAINT "MembershipExtension_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MembershipExtension" ADD CONSTRAINT "MembershipExtension_gymId_membershipId_fkey" FOREIGN KEY ("gymId", "membershipId") REFERENCES "Membership"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MembershipExtension" ADD CONSTRAINT "MembershipExtension_gymId_offerId_fkey" FOREIGN KEY ("gymId", "offerId") REFERENCES "PlanOffer"("gymId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;


-- ═══════════════════════════ Values ═══════════════════════════

ALTER TABLE "MembershipPlan" ADD CONSTRAINT "MembershipPlan_extend_check" CHECK ("extendMinMonthMinor" >= 0);
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_bonus_days_check" CHECK ("bonusDays" >= 0);

ALTER TABLE "PlanOffer" ADD CONSTRAINT "PlanOffer_values" CHECK (
  char_length(name) BETWEEN 2 AND 60
  AND (("extraUnit" = 'DAYS' AND "extraCount" BETWEEN 1 AND 366)
    OR ("extraUnit" = 'WEEKS' AND "extraCount" BETWEEN 1 AND 52)
    OR ("extraUnit" = 'MONTHS' AND "extraCount" BETWEEN 1 AND 12))
  AND "extraPriceMinor" >= 0
  AND "audiences" IS NOT NULL AND cardinality("audiences") >= 1
  AND ("startsOn" IS NULL OR "endsOn" IS NULL OR "startsOn" <= "endsOn"));

ALTER TABLE "MembershipExtension" ADD CONSTRAINT "MembershipExtension_values" CHECK (
  days BETWEEN 1 AND 400
  AND "priceMinor" >= 0
  AND char_length(label) BETWEEN 1 AND 160
  AND (reason IS NULL OR char_length(reason) <= 200));

-- ═══════════════════════════ Data access ═══════════════════════════
-- Staff only: members see the extra days on their membership, not these rows.

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['PlanOffer', 'MembershipExtension'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_read ON %I FOR SELECT USING ("gymId" = app_current_gym_id() AND (SELECT app_can_access_current_gym()))', t);
    EXECUTE format('CREATE POLICY tenant_insert ON %I FOR INSERT WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()))', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION forbid_gym_change()', t || '_gym_immutable', t);
  END LOOP;
END $$;

-- Offers are edited, turned off and archived (never deleted). Extension rows are history: never changed.
CREATE POLICY tenant_update ON "PlanOffer" FOR UPDATE
  USING ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()))
  WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()));

-- CreateEnum
CREATE TYPE "LeadSource" AS ENUM ('WALK_IN', 'PHONE', 'WEBSITE_FORM', 'REFERRAL', 'INSTAGRAM', 'FACEBOOK', 'GOOGLE', 'OTHER');

-- CreateEnum
CREATE TYPE "LeadStage" AS ENUM ('NEW', 'CONTACTED', 'TRIAL_BOOKED', 'TRIAL_VISITED', 'JOINED', 'LOST');

-- CreateEnum
CREATE TYPE "LeadLostReason" AS ENUM ('PRICE', 'TOO_FAR', 'JOINED_ELSEWHERE', 'NO_RESPONSE', 'NOT_INTERESTED', 'OTHER');

-- CreateEnum
CREATE TYPE "LeadGoal" AS ENUM ('WEIGHT_LOSS', 'MUSCLE_GAIN', 'GENERAL_FITNESS', 'SPORT', 'OTHER');

-- CreateEnum
CREATE TYPE "LeadPreferredTime" AS ENUM ('MORNING', 'AFTERNOON', 'EVENING');

-- CreateEnum
CREATE TYPE "LeadActivityKind" AS ENUM ('CREATED', 'NOTE', 'CALL', 'WHATSAPP', 'STAGE_CHANGED', 'ASSIGNED', 'FOLLOW_UP_SET', 'TRIAL_BOOKED', 'TRIAL_VISIT', 'TRIAL_ENDED', 'MATCHED_MEMBER', 'JOINED', 'JOIN_REVERSED', 'LOST', 'REOPENED', 'FORM_RESUBMITTED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'LEAD_NEW';
ALTER TYPE "NotificationType" ADD VALUE 'LEAD_FOLLOW_UP_DUE';

-- AlterEnum
ALTER TYPE "PlanType" ADD VALUE 'TRIAL';

-- AlterTable
ALTER TABLE "Gym" ADD COLUMN     "joinFormEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "trialDays" INTEGER NOT NULL DEFAULT 3;

-- AlterTable
ALTER TABLE "Member" ADD COLUMN     "prospect" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "NotificationPreference" ADD COLUMN     "leads" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "PlatformPlan" ADD COLUMN     "featureMarketing" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "Lead" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL DEFAULT '',
    "phoneEnc" TEXT NOT NULL,
    "phoneBlindIndex" TEXT NOT NULL,
    "email" TEXT,
    "source" "LeadSource" NOT NULL,
    "sourceDetail" TEXT,
    "referredByMemberId" TEXT,
    "goal" "LeadGoal",
    "preferredTime" "LeadPreferredTime",
    "interestedPlanId" TEXT,
    "noteEnc" TEXT,
    "assignedToStaffId" TEXT,
    "stage" "LeadStage" NOT NULL DEFAULT 'NEW',
    "stageBeforeJoin" "LeadStage",
    "lostReason" "LeadLostReason",
    "lostNote" TEXT,
    "nextFollowUpAt" TIMESTAMPTZ(3),
    "nextFollowUpNote" TEXT,
    "followUpNotifiedAt" TIMESTAMPTZ(3),
    "marketingConsent" BOOLEAN NOT NULL DEFAULT false,
    "consentAt" TIMESTAMPTZ(3),
    "memberId" TEXT,
    "trialMembershipId" TEXT,
    "trialVisitedAt" TIMESTAMPTZ(3),
    "joinedAt" TIMESTAMPTZ(3),
    "joinedInvoiceId" TEXT,
    "joinedAmountMinor" INTEGER,
    "createdVia" TEXT NOT NULL DEFAULT 'STAFF',
    "newNotifiedAt" TIMESTAMPTZ(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Lead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadActivity" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "kind" "LeadActivityKind" NOT NULL,
    "automatic" BOOLEAN NOT NULL DEFAULT false,
    "staffId" TEXT,
    "body" TEXT,
    "data" JSONB,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "LeadActivity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Lead_gymId_stage_idx" ON "Lead"("gymId", "stage");

-- CreateIndex
CREATE INDEX "Lead_gymId_phoneBlindIndex_idx" ON "Lead"("gymId", "phoneBlindIndex");

-- CreateIndex
CREATE INDEX "Lead_gymId_memberId_idx" ON "Lead"("gymId", "memberId");

-- CreateIndex
CREATE INDEX "Lead_gymId_nextFollowUpAt_idx" ON "Lead"("gymId", "nextFollowUpAt");

-- CreateIndex
CREATE INDEX "Lead_gymId_createdAt_idx" ON "Lead"("gymId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Lead_gymId_id_key" ON "Lead"("gymId", "id");

-- CreateIndex
CREATE INDEX "LeadActivity_gymId_leadId_at_idx" ON "LeadActivity"("gymId", "leadId", "at");

-- CreateIndex
CREATE INDEX "Member_gymId_prospect_idx" ON "Member"("gymId", "prospect");

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_gymId_memberId_fkey" FOREIGN KEY ("gymId", "memberId") REFERENCES "Member"("gymId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_gymId_referredByMemberId_fkey" FOREIGN KEY ("gymId", "referredByMemberId") REFERENCES "Member"("gymId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_gymId_assignedToStaffId_fkey" FOREIGN KEY ("gymId", "assignedToStaffId") REFERENCES "StaffMember"("gymId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_gymId_interestedPlanId_fkey" FOREIGN KEY ("gymId", "interestedPlanId") REFERENCES "MembershipPlan"("gymId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "LeadActivity" ADD CONSTRAINT "LeadActivity_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadActivity" ADD CONSTRAINT "LeadActivity_gymId_leadId_fkey" FOREIGN KEY ("gymId", "leadId") REFERENCES "Lead"("gymId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;


-- ═══════════════════ Marketing: checks, uniqueness, row-level security ═══════════════════
-- See docs/MARKETING.md.

ALTER TABLE "Gym" ADD CONSTRAINT "Gym_trialDays_check" CHECK ("trialDays" BETWEEN 1 AND 14);
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_values_check" CHECK (
  length("firstName") BETWEEN 1 AND 60 AND length("lastName") <= 60
  AND ("stage" = 'LOST') = ("lostReason" IS NOT NULL)
  AND ("stage" <> 'JOINED' OR "joinedAt" IS NOT NULL)
  AND "createdVia" IN ('STAFF', 'JOIN_FORM')
  AND ("joinedAmountMinor" IS NULL OR "joinedAmountMinor" >= 0));

-- One lead being worked on per phone number, and per member.
CREATE UNIQUE INDEX "Lead_open_phone_key" ON "Lead"("gymId", "phoneBlindIndex")
  WHERE "stage" IN ('NEW', 'CONTACTED', 'TRIAL_BOOKED', 'TRIAL_VISITED');
CREATE UNIQUE INDEX "Lead_open_member_key" ON "Lead"("gymId", "memberId")
  WHERE "memberId" IS NOT NULL AND "stage" IN ('NEW', 'CONTACTED', 'TRIAL_BOOKED', 'TRIAL_VISITED');
-- (The one-trial-plan-per-gym index is in the next migration: it needs the new TRIAL value committed.)

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['Lead', 'LeadActivity'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_read ON %I FOR SELECT USING ("gymId" = app_current_gym_id() AND (SELECT app_can_access_current_gym()))', t);
    EXECUTE format('CREATE POLICY tenant_insert ON %I FOR INSERT WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()))', t);
    EXECUTE format('CREATE POLICY tenant_delete ON %I FOR DELETE USING ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()))', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION forbid_gym_change()', t || '_gym_immutable', t);
  END LOOP;
END $$;
-- Leads are edited; their history is append-only (removed only with the lead).
CREATE POLICY tenant_update ON "Lead" FOR UPDATE
  USING ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()))
  WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()));

-- A fingerprint punch (device context) records a trial visit: it may read and move the member's
-- lead and add an automatic history entry, nothing else.
CREATE POLICY device_read ON "Lead" FOR SELECT USING ("gymId" = app_current_gym_id() AND (SELECT app_is_current_device()));
CREATE POLICY device_update ON "Lead" FOR UPDATE
  USING ("gymId" = app_current_gym_id() AND (SELECT app_is_current_device()))
  WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_current_device()));
CREATE POLICY device_insert ON "LeadActivity" FOR INSERT
  WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_current_device()) AND "automatic" AND "staffId" IS NULL);

-- ═══════════════════ The public join page (/join/{slug}) ═══════════════════
-- No signed-in user: the page reads only the gym's public fields, and writes a lead through one
-- narrow function, like the /iclock device endpoint. The app also checks the subscription with
-- computeSubscriptionAccess() before calling submit.

CREATE FUNCTION app_join_form_lookup(p_slug text)
RETURNS TABLE (gym_id text, name text, logo_file_id text, brand_color text, address text, timezone text,
               form_enabled boolean, gym_status text, sub_status text, trial_ends_at timestamptz, period_end timestamptz, feature boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
  SELECT g.id, g.name, g."logoFileId", g."brandColor", g.address, g.timezone,
         g."joinFormEnabled", g.status::text, s.status::text, s."trialEndsAt", s."currentPeriodEnd", COALESCE(p."featureMarketing", false)
    FROM "Gym" g
    LEFT JOIN "GymSubscription" s ON s."gymId" = g.id
    LEFT JOIN "PlatformPlan" p ON p.id = s."planId"
   WHERE g.slug = p_slug
$$;
REVOKE ALL ON FUNCTION app_join_form_lookup(text) FROM PUBLIC;

-- Returns 'created', 'resubmitted' (an open lead with this phone got a history entry) or 'closed'.
CREATE FUNCTION app_join_form_submit(p_id text, p_gym_id text, p_first text, p_last text, p_phone_enc text, p_phone_bi text,
                                     p_goal text, p_time text, p_consent boolean, p_source text, p_detail text)
RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
DECLARE
  v_open boolean;
  v_lead text;
BEGIN
  SELECT g."joinFormEnabled" AND g.status::text IN ('ACTIVE', 'TRIAL') AND COALESCE(p."featureMarketing", false)
    INTO v_open
    FROM "Gym" g
    LEFT JOIN "GymSubscription" s ON s."gymId" = g.id
    LEFT JOIN "PlatformPlan" p ON p.id = s."planId"
   WHERE g.id = p_gym_id;
  IF NOT COALESCE(v_open, false) THEN
    RETURN 'closed';
  END IF;

  INSERT INTO "Lead" (id, "gymId", "firstName", "lastName", "phoneEnc", "phoneBlindIndex", source, "sourceDetail",
                      goal, "preferredTime", "marketingConsent", "consentAt", "createdVia", "updatedAt")
  VALUES (p_id, p_gym_id, left(p_first, 60), left(COALESCE(p_last, ''), 60), p_phone_enc, p_phone_bi, p_source::"LeadSource", left(p_detail, 120),
          p_goal::"LeadGoal", p_time::"LeadPreferredTime", p_consent, CASE WHEN p_consent THEN now() END, 'JOIN_FORM', now())
  ON CONFLICT ("gymId", "phoneBlindIndex") WHERE "stage" IN ('NEW', 'CONTACTED', 'TRIAL_BOOKED', 'TRIAL_VISITED') DO NOTHING;

  IF FOUND THEN
    INSERT INTO "LeadActivity" (id, "gymId", "leadId", kind, automatic, body, "updatedAt")
    VALUES (gen_random_uuid()::text, p_gym_id, p_id, 'CREATED', true, 'From the website join form', now());
    RETURN 'created';
  END IF;

  SELECT id INTO v_lead FROM "Lead"
   WHERE "gymId" = p_gym_id AND "phoneBlindIndex" = p_phone_bi AND "stage" IN ('NEW', 'CONTACTED', 'TRIAL_BOOKED', 'TRIAL_VISITED');
  INSERT INTO "LeadActivity" (id, "gymId", "leadId", kind, automatic, body, "updatedAt")
  VALUES (gen_random_uuid()::text, p_gym_id, v_lead, 'FORM_RESUBMITTED', true, 'Filled in the join form again', now());
  IF p_consent THEN
    UPDATE "Lead" SET "marketingConsent" = true, "consentAt" = COALESCE("consentAt", now()), "updatedAt" = now() WHERE id = v_lead;
  END IF;
  RETURN 'resubmitted';
END
$$;
REVOKE ALL ON FUNCTION app_join_form_submit(text, text, text, text, text, text, text, text, boolean, text, text) FROM PUBLIC;

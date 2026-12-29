-- Guest passes, referrals and freeze requests (docs/superpowers/specs/2026-12-29-guest-pass-freeze-design.md).

-- AlterTable
ALTER TABLE "Gym" ADD COLUMN     "guestPassEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "guestPassesPerMonth" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "referralRewardDays" INTEGER NOT NULL DEFAULT 15;

-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "referralRewardAt" TIMESTAMPTZ(3),
ADD COLUMN     "referralRewardDays" INTEGER;

-- CreateTable
CREATE TABLE "FreezeRequest" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "membershipId" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "days" INTEGER NOT NULL,
    "reason" "FreezeReason" NOT NULL,
    "note" TEXT,
    "status" "FreezeRequestStatus" NOT NULL DEFAULT 'PENDING',
    "decidedById" TEXT,
    "decidedAt" TIMESTAMPTZ(3),
    "declineNote" TEXT,
    "freezeId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "FreezeRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GuestPass" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "visitDate" DATE NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GuestPass_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FreezeRequest_gymId_status_idx" ON "FreezeRequest"("gymId", "status");

-- CreateIndex
CREATE INDEX "FreezeRequest_gymId_memberId_idx" ON "FreezeRequest"("gymId", "memberId");

-- CreateIndex
CREATE INDEX "GuestPass_gymId_memberId_createdAt_idx" ON "GuestPass"("gymId", "memberId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "GuestPass_gymId_leadId_key" ON "GuestPass"("gymId", "leadId");

-- AddForeignKey
ALTER TABLE "FreezeRequest" ADD CONSTRAINT "FreezeRequest_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FreezeRequest" ADD CONSTRAINT "FreezeRequest_gymId_memberId_fkey" FOREIGN KEY ("gymId", "memberId") REFERENCES "Member"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FreezeRequest" ADD CONSTRAINT "FreezeRequest_gymId_membershipId_fkey" FOREIGN KEY ("gymId", "membershipId") REFERENCES "Membership"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestPass" ADD CONSTRAINT "GuestPass_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestPass" ADD CONSTRAINT "GuestPass_gymId_memberId_fkey" FOREIGN KEY ("gymId", "memberId") REFERENCES "Member"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestPass" ADD CONSTRAINT "GuestPass_gymId_leadId_fkey" FOREIGN KEY ("gymId", "leadId") REFERENCES "Lead"("gymId", "id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ═══════════════════════════ Values ═══════════════════════════

ALTER TABLE "Gym" ADD CONSTRAINT "Gym_guestPass_check" CHECK ("guestPassesPerMonth" BETWEEN 1 AND 10 AND "referralRewardDays" BETWEEN 0 AND 90);

ALTER TABLE "FreezeRequest" ADD CONSTRAINT "FreezeRequest_values" CHECK (
  days BETWEEN 1 AND 90
  AND (note IS NULL OR char_length(note) <= 200)
  AND ("declineNote" IS NULL OR char_length("declineNote") <= 200)
  AND ((status IN ('APPROVED', 'DECLINED')) = ("decidedAt" IS NOT NULL))
  AND ((status = 'APPROVED') = ("freezeId" IS NOT NULL))
  AND (status <> 'DECLINED' OR "declineNote" IS NOT NULL));

-- One request waiting per membership.
CREATE UNIQUE INDEX "FreezeRequest_one_pending" ON "FreezeRequest"("gymId", "membershipId") WHERE status = 'PENDING';

-- Guest pass leads are created by app_guest_pass_create().
ALTER TABLE "Lead" DROP CONSTRAINT "Lead_values_check";
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_values_check" CHECK (
  length("firstName") BETWEEN 1 AND 60 AND length("lastName") <= 60
  AND ("stage" = 'LOST') = ("lostReason" IS NOT NULL)
  AND ("stage" <> 'JOINED' OR "joinedAt" IS NOT NULL)
  AND "createdVia" IN ('STAFF', 'JOIN_FORM', 'META', 'GUEST_PASS')
  AND ("joinedAmountMinor" IS NULL OR "joinedAmountMinor" >= 0)
  AND ("referralRewardDays" IS NULL OR "referralRewardDays" BETWEEN 0 AND 90));

-- ═══════════════════════════ Data access ═══════════════════════════

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['FreezeRequest', 'GuestPass'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_read ON %I FOR SELECT USING ("gymId" = app_current_gym_id() AND (SELECT app_can_access_current_gym()))', t);
    EXECUTE format('CREATE POLICY member_own_read ON %I FOR SELECT USING ("gymId" = app_current_gym_id() AND "memberId" = (SELECT app_current_member_id()))', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION forbid_gym_change()', t || '_gym_immutable', t);
  END LOOP;
END $$;

-- Staff decide requests (the app checks members.edit). Nobody deletes them.
CREATE POLICY tenant_insert ON "FreezeRequest" FOR INSERT WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()));
CREATE POLICY tenant_update ON "FreezeRequest" FOR UPDATE
  USING ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()))
  WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()));

-- A member asks (a new PENDING request on their own membership) and may cancel it, as a member action.
CREATE POLICY member_action_insert ON "FreezeRequest" FOR INSERT
  WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_member_action())
    AND "memberId" = (SELECT app_current_member_id()) AND status = 'PENDING'
    AND "decidedById" IS NULL AND "decidedAt" IS NULL AND "declineNote" IS NULL AND "freezeId" IS NULL
    AND EXISTS (SELECT 1 FROM "Membership" m WHERE m.id = "membershipId" AND m."memberId" = (SELECT app_current_member_id())));
CREATE POLICY member_action_update ON "FreezeRequest" FOR UPDATE
  USING ("gymId" = app_current_gym_id() AND (SELECT app_is_member_action()) AND "memberId" = (SELECT app_current_member_id()))
  WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_member_action()) AND "memberId" = (SELECT app_current_member_id()));

-- Outside staff contexts a request can only go from PENDING to CANCELLED, nothing else.
CREATE FUNCTION freeze_request_non_staff_update_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = "gym-admin-portal", pg_temp AS $$
BEGIN
  IF app_current_gym_id() IS NULL OR (SELECT app_is_staff_of_current_gym()) THEN
    RETURN NEW; -- owner role (jobs) or real staff
  END IF;
  IF OLD.status <> 'PENDING' OR NEW.status <> 'CANCELLED'
     OR (to_jsonb(NEW) - 'status' - 'updatedAt') IS DISTINCT FROM (to_jsonb(OLD) - 'status' - 'updatedAt') THEN
    RAISE EXCEPTION 'a member can only cancel a waiting freeze request' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "FreezeRequest_non_staff_update_guard" BEFORE UPDATE ON "FreezeRequest"
  FOR EACH ROW EXECUTE FUNCTION freeze_request_non_staff_update_guard();

-- ═══════════════════════════ Guest passes ═══════════════════════════
-- Members can't write leads. A guest pass is created only here, for the member and gym of the
-- session (never from parameters). Returns created, closed, limit or taken; "taken" covers the
-- member's own number, any member's and any open lead's, so the app can't reveal which.
CREATE FUNCTION app_guest_pass_create(p_id text, p_lead_id text, p_first text, p_last text, p_phone_enc text, p_phone_bi text,
                                      p_visit date, p_follow_up timestamptz, p_follow_note text, p_month_start timestamptz)
RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
DECLARE
  v_gym text := app_current_gym_id();
  v_member text := app_current_member_id();
  v_open boolean;
  v_limit integer;
  v_used integer;
  v_name text;
  v_own_bi text;
BEGIN
  IF v_gym IS NULL OR v_member IS NULL OR NOT (SELECT app_is_member_action()) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  SELECT g."guestPassEnabled" AND g.status::text IN ('ACTIVE', 'TRIAL') AND COALESCE(p."featureMarketing", false), g."guestPassesPerMonth"
    INTO v_open, v_limit
    FROM "Gym" g
    LEFT JOIN "GymSubscription" s ON s."gymId" = g.id
    LEFT JOIN "PlatformPlan" p ON p.id = s."planId"
   WHERE g.id = v_gym;
  IF NOT COALESCE(v_open, false) THEN
    RETURN 'closed';
  END IF;

  -- One at a time per member, so a double tap can't go over the month's passes.
  PERFORM pg_advisory_xact_lock(hashtext('guest-pass:' || v_member));
  SELECT count(*) INTO v_used FROM "GuestPass" WHERE "gymId" = v_gym AND "memberId" = v_member AND "createdAt" >= p_month_start;
  IF v_used >= v_limit THEN
    RETURN 'limit';
  END IF;

  SELECT "firstName" || CASE WHEN "lastName" <> '' THEN ' ' || "lastName" ELSE '' END, "phoneBlindIndex"
    INTO v_name, v_own_bi
    FROM "Member" WHERE id = v_member AND "gymId" = v_gym AND "deletedAt" IS NULL;
  IF v_name IS NULL THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  IF v_own_bi IS NOT DISTINCT FROM p_phone_bi
     OR EXISTS (SELECT 1 FROM "Member" WHERE "gymId" = v_gym AND "phoneBlindIndex" = p_phone_bi AND "deletedAt" IS NULL)
     OR EXISTS (SELECT 1 FROM "Lead" WHERE "gymId" = v_gym AND "phoneBlindIndex" = p_phone_bi
                  AND stage IN ('NEW', 'CONTACTED', 'TRIAL_BOOKED', 'TRIAL_VISITED')) THEN
    RETURN 'taken';
  END IF;

  -- The enquiry messages (First reply and reminders) don't start: the member invited them personally.
  INSERT INTO "Lead" (id, "gymId", "firstName", "lastName", "phoneEnc", "phoneBlindIndex", source, "sourceDetail", "referredByMemberId",
                      "whatsappUpdates", "whatsappUpdatesAt", "whatsappUpdatesSource", "nextFollowUpAt", "nextFollowUpNote",
                      "autoStatus", "autoEndedAt", "autoEndReason", "createdVia", "updatedAt")
  VALUES (p_lead_id, v_gym, left(p_first, 60), left(COALESCE(p_last, ''), 60), p_phone_enc, p_phone_bi, 'REFERRAL',
          left('Guest pass from ' || v_name, 120), v_member, true, now(), 'GUEST_PASS', p_follow_up, left(p_follow_note, 200),
          'STOPPED', now(), 'GUEST_PASS', 'GUEST_PASS', now());
  INSERT INTO "LeadActivity" (id, "gymId", "leadId", kind, automatic, body, "updatedAt")
  -- The history is insert-only, so it doesn't name the member (erasing them rewrites the lead's own fields).
  VALUES (gen_random_uuid()::text, v_gym, p_lead_id, 'CREATED', true, 'Guest pass from a member', now());
  INSERT INTO "GuestPass" (id, "gymId", "memberId", "leadId", "visitDate") VALUES (p_id, v_gym, v_member, p_lead_id, p_visit);
  RETURN 'created';
END
$$;
REVOKE ALL ON FUNCTION app_guest_pass_create(text, text, text, text, text, text, date, timestamptz, text, timestamptz) FROM PUBLIC;

-- The people a member invited (guest passes and referrals), newest first: first name and last
-- initial only, for the member of the session.
CREATE FUNCTION app_member_referrals()
RETURNS TABLE (first_name text, last_initial text, stage text, created_at timestamptz, visit_date date, joined_at timestamptz, reward_days integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
  SELECT l."firstName", left(l."lastName", 1), l.stage::text, l."createdAt", gp."visitDate", l."joinedAt", l."referralRewardDays"
    FROM "Lead" l
    LEFT JOIN "GuestPass" gp ON gp."gymId" = l."gymId" AND gp."leadId" = l.id
   WHERE app_current_member_id() IS NOT NULL
     AND l."gymId" = app_current_gym_id()
     AND l."referredByMemberId" = app_current_member_id()
   ORDER BY l."createdAt" DESC
   LIMIT 30
$$;
REVOKE ALL ON FUNCTION app_member_referrals() FROM PUBLIC;

-- ═══════════════════════════ Join page: the referral code ═══════════════════════════
-- ?ref=PRIYA42 links a NEW lead to that member when the letters match their first name. An existing
-- lead never takes a referrer from the form: otherwise a member could type any phone with their own
-- code and see that lead's name in their referrals.

CREATE FUNCTION app_join_form_submit(p_id text, p_gym_id text, p_first text, p_last text, p_phone_enc text, p_phone_bi text,
                                     p_goal text, p_time text, p_consent boolean, p_source text, p_detail text,
                                     p_whatsapp boolean, p_ref_no integer, p_ref_name text)
RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
DECLARE
  v_open boolean;
  v_lead text;
  v_ref text;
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

  IF p_ref_no IS NOT NULL THEN
    SELECT id INTO v_ref FROM "Member"
     WHERE "gymId" = p_gym_id AND "memberNumber" = p_ref_no AND "deletedAt" IS NULL AND NOT prospect
       AND COALESCE(NULLIF(upper(left(regexp_replace("firstName", '[^A-Za-z]', '', 'g'), 6)), ''), 'GYM') = p_ref_name;
  END IF;

  INSERT INTO "Lead" (id, "gymId", "firstName", "lastName", "phoneEnc", "phoneBlindIndex", source, "sourceDetail",
                      goal, "preferredTime", "marketingConsent", "consentAt", "whatsappUpdates", "whatsappUpdatesAt",
                      "whatsappUpdatesSource", "referredByMemberId", "createdVia", "updatedAt")
  VALUES (p_id, p_gym_id, left(p_first, 60), left(COALESCE(p_last, ''), 60), p_phone_enc, p_phone_bi,
          CASE WHEN v_ref IS NOT NULL THEN 'REFERRAL'::"LeadSource" ELSE p_source::"LeadSource" END, left(p_detail, 120),
          p_goal::"LeadGoal", p_time::"LeadPreferredTime", p_consent, CASE WHEN p_consent THEN now() END, COALESCE(p_whatsapp, false),
          CASE WHEN p_whatsapp THEN now() END, CASE WHEN p_whatsapp THEN 'JOIN_FORM'::"WaConsentSource" END, v_ref, 'JOIN_FORM', now())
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
  IF p_whatsapp THEN
    UPDATE "Lead" SET "whatsappUpdates" = true, "whatsappUpdatesAt" = now(), "whatsappUpdatesSource" = 'JOIN_FORM',
                      "whatsappUpdatesById" = NULL, "updatedAt" = now()
     WHERE id = v_lead;
  END IF;
  RETURN 'resubmitted';
END
$$;
REVOKE ALL ON FUNCTION app_join_form_submit(text, text, text, text, text, text, text, text, boolean, text, text, boolean, integer, text) FROM PUBLIC;

-- The signature before referral codes stays for one release: the build still running while a deploy
-- migrates calls it. Drop it in a later migration.
CREATE OR REPLACE FUNCTION app_join_form_submit(p_id text, p_gym_id text, p_first text, p_last text, p_phone_enc text, p_phone_bi text,
                                                p_goal text, p_time text, p_consent boolean, p_source text, p_detail text, p_whatsapp boolean)
RETURNS text
LANGUAGE sql VOLATILE SECURITY INVOKER SET search_path = "gym-admin-portal", pg_temp AS $$
  SELECT app_join_form_submit(p_id, p_gym_id, p_first, p_last, p_phone_enc, p_phone_bi, p_goal, p_time, p_consent, p_source, p_detail, p_whatsapp, NULL::integer, NULL::text);
$$;
REVOKE ALL ON FUNCTION app_join_form_submit(text, text, text, text, text, text, text, text, boolean, text, text, boolean) FROM PUBLIC;

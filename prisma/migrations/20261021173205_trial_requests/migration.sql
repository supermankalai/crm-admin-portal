-- CreateEnum
CREATE TYPE "TrialRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'COMPLETED');

-- CreateTable
CREATE TABLE "TrialRequest" (
    "id" TEXT NOT NULL,
    "gymName" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "timezone" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "contactName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "message" TEXT,
    "requestedByUserId" TEXT,
    "status" "TrialRequestStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMPTZ(3),
    "decisionNote" TEXT,
    "tokenHash" TEXT,
    "tokenExpiresAt" TIMESTAMPTZ(3),
    "gymId" TEXT,
    "completedAt" TIMESTAMPTZ(3),
    "ip" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "TrialRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TrialRequest_tokenHash_key" ON "TrialRequest"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "TrialRequest_gymId_key" ON "TrialRequest"("gymId");

-- CreateIndex
CREATE INDEX "TrialRequest_status_createdAt_idx" ON "TrialRequest"("status", "createdAt");

-- CreateIndex
CREATE INDEX "TrialRequest_email_idx" ON "TrialRequest"("email");

-- AddForeignKey
ALTER TABLE "TrialRequest" ADD CONSTRAINT "TrialRequest_planId_fkey" FOREIGN KEY ("planId") REFERENCES "PlatformPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrialRequest" ADD CONSTRAINT "TrialRequest_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrialRequest" ADD CONSTRAINT "TrialRequest_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ═══════════════════════════ Trial requests: rules, access and the approved sign-up ═══════════════════════════

ALTER TABLE "TrialRequest" ADD CONSTRAINT "TrialRequest_values" CHECK (
  email = lower(btrim(email)) AND length(email) BETWEEN 3 AND 254
  AND length(btrim("gymName")) BETWEEN 2 AND 80 AND length(btrim("contactName")) BETWEEN 2 AND 80
  AND (phone IS NULL OR length(phone) <= 32) AND (message IS NULL OR length(message) <= 1000)
  AND ("decisionNote" IS NULL OR length("decisionNote") <= 500)
  AND ((status = 'APPROVED') = ("tokenHash" IS NOT NULL)) AND ((status = 'COMPLETED') = ("gymId" IS NOT NULL)));

-- Only platform admins read and review requests. They're created and completed only through the
-- SECURITY DEFINER functions below (sign-up visitors have no direct access), never deleted.
ALTER TABLE "TrialRequest" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "TrialRequest" FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_admin_read ON "TrialRequest" FOR SELECT USING ((SELECT app_is_platform_admin()));
CREATE POLICY platform_admin_update ON "TrialRequest" FOR UPDATE
  USING ((SELECT app_is_platform_admin())) WITH CHECK ((SELECT app_is_platform_admin()));

-- Is this web address taken by a gym, or reserved by a request waiting for review or sign-up?
CREATE FUNCTION trial_slug_unavailable(p_slug text, p_except_request text DEFAULT NULL) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM "Gym" WHERE slug = p_slug)
      OR EXISTS (SELECT 1 FROM "TrialRequest" r WHERE r.slug = p_slug AND r.status IN ('PENDING', 'APPROVED')
                   AND r.id IS DISTINCT FROM p_except_request)
$$;
REVOKE ALL ON FUNCTION trial_slug_unavailable(text, text) FROM PUBLIC;

-- A visitor (or a signed-in user adding a gym) asks for a trial. Nothing is created but the request.
-- Signed-in: the request is for their own account's email.
CREATE FUNCTION trial_request_create(
  p_gym_name text, p_slug text, p_timezone text, p_currency text, p_plan_code text,
  p_contact_name text, p_email text, p_phone text, p_message text, p_ip text
) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
DECLARE
  v_user_id text := app_current_user_id();
  v_email text := NULLIF(lower(btrim(p_email)), '');
  v_plan_id text;
  v_id text := gen_random_uuid()::text;
BEGIN
  IF v_user_id IS NOT NULL THEN
    SELECT email INTO v_email FROM "User" WHERE id = v_user_id;
    IF v_email IS NULL THEN RAISE EXCEPTION 'signup:unknown_user' USING ERRCODE = 'P0001'; END IF;
  END IF;
  IF v_email IS NULL THEN RAISE EXCEPTION 'signup:missing_owner' USING ERRCODE = 'P0001'; END IF;
  SELECT id INTO v_plan_id FROM "PlatformPlan" WHERE code = upper(btrim(p_plan_code)) AND "isActive";
  IF v_plan_id IS NULL THEN RAISE EXCEPTION 'signup:invalid_plan' USING ERRCODE = 'P0001'; END IF;
  -- Serialise requests for the same address and the same email.
  PERFORM pg_advisory_xact_lock(hashtext('trial-slug:' || p_slug));
  PERFORM pg_advisory_xact_lock(hashtext('trial-email:' || v_email));
  IF trial_slug_unavailable(p_slug) THEN RAISE EXCEPTION 'signup:slug_taken' USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM "TrialRequest" WHERE email = v_email AND status = 'PENDING') THEN
    RAISE EXCEPTION 'trial:already_pending' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO "TrialRequest" (id, "gymName", slug, timezone, currency, "planId", "contactName", email, phone, message,
                              "requestedByUserId", ip, "createdAt", "updatedAt")
  VALUES (v_id, btrim(p_gym_name), p_slug, p_timezone, p_currency, v_plan_id,
          COALESCE(NULLIF(btrim(p_contact_name), ''), (SELECT name FROM "User" WHERE id = v_user_id)),
          v_email, NULLIF(btrim(p_phone), ''), NULLIF(btrim(p_message), ''), v_user_id, p_ip, now(), now());
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION trial_request_create(text, text, text, text, text, text, text, text, text, text) FROM PUBLIC;

-- What an approved sign-up link is for (shown on the sign-up page). Only live, unused links.
CREATE FUNCTION trial_request_for_token(p_token_hash text)
RETURNS TABLE (id text, gym_name text, slug text, timezone text, currency text, plan_name text, contact_name text,
               email text, has_account boolean, expires_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
  SELECT r.id, r."gymName", r.slug, r.timezone, r.currency, p.name, r."contactName", r.email,
         EXISTS (SELECT 1 FROM "User" u WHERE u.email = r.email), r."tokenExpiresAt"
    FROM "TrialRequest" r JOIN "PlatformPlan" p ON p.id = r."planId"
   WHERE r."tokenHash" = p_token_hash AND r.status = 'APPROVED' AND r."tokenExpiresAt" > now()
$$;
REVOKE ALL ON FUNCTION trial_request_for_token(text) FROM PUBLIC;

-- Creating a gym now needs an approved trial request's sign-up link. Everything about the gym
-- (name, address, plan, time zone, currency) comes from the approved request; the caller only
-- supplies the new owner's name and password, or is already signed in as the requester.
DROP FUNCTION signup_create_gym(text, text, text, text, text, text, text, text);

CREATE FUNCTION signup_create_gym(
  p_token_hash text,
  p_new_user_name text,
  p_new_user_password_hash text
) RETURNS TABLE (gym_id text, user_id text, trial_ends_at timestamptz, gym_slug text, request_id text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
DECLARE
  v_user_id text := app_current_user_id();
  v_req "TrialRequest"%ROWTYPE;
  v_gym_id text := gen_random_uuid()::text;
  v_staff_id text := gen_random_uuid()::text;
  v_location_id text := gen_random_uuid()::text;
  v_plan_code text;
  v_now timestamptz := now();
  v_trial_end timestamptz := now() + interval '14 days';
  v_name text := NULLIF(btrim(p_new_user_name), '');
BEGIN
  -- Locked, so one link can't create two gyms.
  SELECT * INTO v_req FROM "TrialRequest" WHERE "tokenHash" = p_token_hash FOR UPDATE;
  IF NOT FOUND OR v_req.status <> 'APPROVED' OR v_req."tokenExpiresAt" <= v_now THEN
    RAISE EXCEPTION 'signup:link_invalid' USING ERRCODE = 'P0001';
  END IF;
  SELECT code INTO v_plan_code FROM "PlatformPlan" WHERE id = v_req."planId" AND "isActive";
  IF v_plan_code IS NULL THEN RAISE EXCEPTION 'signup:invalid_plan' USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM "Gym" WHERE slug = v_req.slug) THEN RAISE EXCEPTION 'signup:slug_taken' USING ERRCODE = 'P0001'; END IF;

  IF v_user_id IS NULL THEN
    IF v_name IS NULL OR p_new_user_password_hash IS NULL OR p_new_user_password_hash NOT LIKE '$argon2id$%' THEN
      RAISE EXCEPTION 'signup:missing_owner' USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM "User" WHERE email = v_req.email) THEN
      RAISE EXCEPTION 'signup:email_taken' USING ERRCODE = 'P0001';
    END IF;
    v_user_id := gen_random_uuid()::text;
    INSERT INTO "User" (id, email, name, "passwordHash", "createdAt", "updatedAt")
    VALUES (v_user_id, v_req.email, v_name, p_new_user_password_hash, v_now, v_now);
  ELSIF NOT EXISTS (SELECT 1 FROM "User" WHERE id = v_user_id AND email = v_req.email) THEN
    -- Signed in, but not as the person who asked.
    RAISE EXCEPTION 'signup:wrong_account' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO "Gym" (id, slug, name, status, timezone, currency, "createdAt", "updatedAt")
  VALUES (v_gym_id, v_req.slug, btrim(v_req."gymName"), 'TRIAL', v_req.timezone, v_req.currency, v_now, v_now);

  INSERT INTO "StaffMember" (id, "gymId", "userId", role, status, title, "createdAt", "updatedAt")
  VALUES (v_staff_id, v_gym_id, v_user_id, 'OWNER', 'ACTIVE', 'Owner', v_now, v_now);

  INSERT INTO "GymSubscription" (id, "gymId", "planId", status, "trialEndsAt", "currentPeriodStart",
                                 "currentPeriodEnd", provider, "createdAt", "updatedAt")
  VALUES (gen_random_uuid()::text, v_gym_id, v_req."planId", 'TRIALING', v_trial_end, v_now, v_trial_end,
          'MANUAL', v_now, v_now);

  INSERT INTO "SubscriptionHistory" (id, "gymId", action, "toPlanId", "toStatus", "newPeriodEnd",
                                     "actorUserId", note, "createdAt", "updatedAt")
  VALUES (gen_random_uuid()::text, v_gym_id, 'TRIAL_STARTED', v_req."planId", 'TRIALING', v_trial_end,
          v_user_id, 'Approved trial request', v_now, v_now);

  INSERT INTO "Location" (id, "gymId", name, "createdAt", "updatedAt")
  VALUES (v_location_id, v_gym_id, 'Main location', v_now, v_now);

  INSERT INTO "OpeningHours" (id, "gymId", "locationId", "dayOfWeek", "openMinute", "closeMinute",
                              "isClosed", "createdAt", "updatedAt")
  SELECT gen_random_uuid()::text, v_gym_id, v_location_id, d,
         CASE WHEN d = 0 THEN 7 * 60 ELSE 6 * 60 END,
         CASE WHEN d = 0 THEN 13 * 60 ELSE 22 * 60 END,
         false, v_now, v_now
  FROM generate_series(0, 6) AS d;

  INSERT INTO "GymCounter" (id, "gymId", key, value, "createdAt", "updatedAt")
  VALUES (gen_random_uuid()::text, v_gym_id, 'member', 0, v_now, v_now),
         (gen_random_uuid()::text, v_gym_id, 'invoice', 0, v_now, v_now);

  INSERT INTO "AuditLog" (id, "gymId", "actorUserId", "actorType", action, "entityType", "entityId",
                          changes, "createdAt", "updatedAt")
  VALUES (gen_random_uuid()::text, v_gym_id, v_user_id, 'USER', 'gym.create', 'Gym', v_gym_id,
          jsonb_build_object('plan', v_plan_code, 'trialEndsAt', v_trial_end, 'trialRequest', v_req.id), v_now, v_now);

  UPDATE "TrialRequest" SET status = 'COMPLETED', "gymId" = v_gym_id, "completedAt" = v_now, "tokenHash" = NULL,
                            "tokenExpiresAt" = NULL, "updatedAt" = v_now
   WHERE id = v_req.id;

  RETURN QUERY SELECT v_gym_id, v_user_id, v_trial_end, v_req.slug, v_req.id;
END $$;
REVOKE ALL ON FUNCTION signup_create_gym(text, text, text) FROM PUBLIC;

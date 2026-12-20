-- AlterEnum
ALTER TYPE "TrialRequestStatus" ADD VALUE 'UNCONFIRMED';

-- AlterTable
ALTER TABLE "TrialRequest" ADD COLUMN     "city" TEXT,
ADD COLUMN     "confirmExpiresAt" TIMESTAMPTZ(3),
ADD COLUMN     "confirmSends" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "confirmTokenHash" TEXT,
ADD COLUMN     "confirmedAt" TIMESTAMPTZ(3),
ADD COLUMN     "heardFrom" TEXT,
ADD COLUMN     "internalNote" TEXT,
ADD COLUMN     "locations" INTEGER,
ADD COLUMN     "membersRange" TEXT,
ADD COLUMN     "reminderSentAt" TIMESTAMPTZ(3);

-- CreateIndex
CREATE UNIQUE INDEX "TrialRequest_confirmTokenHash_key" ON "TrialRequest"("confirmTokenHash");


-- ═══════════════════════ Trial requests: confirm the email first, richer details ═══════════════════════
-- (The new UNCONFIRMED value can't be used as an enum literal in the migration that adds it, so
-- these compare status as text.)

ALTER TABLE "TrialRequest" DROP CONSTRAINT "TrialRequest_values";
ALTER TABLE "TrialRequest" ADD CONSTRAINT "TrialRequest_values" CHECK (
  email = lower(btrim(email)) AND length(email) BETWEEN 3 AND 254
  AND length(btrim("gymName")) BETWEEN 2 AND 80 AND length(btrim("contactName")) BETWEEN 2 AND 80
  AND (phone IS NULL OR length(phone) <= 32) AND (message IS NULL OR length(message) <= 1000)
  AND ("decisionNote" IS NULL OR length("decisionNote") <= 500) AND ("internalNote" IS NULL OR length("internalNote") <= 2000)
  AND (city IS NULL OR length(city) <= 80) AND ("membersRange" IS NULL OR length("membersRange") <= 20)
  AND (locations IS NULL OR locations BETWEEN 1 AND 500) AND ("heardFrom" IS NULL OR length("heardFrom") <= 40)
  AND ((status::text = 'APPROVED') = ("tokenHash" IS NOT NULL)) AND ((status::text = 'COMPLETED') = ("gymId" IS NOT NULL))
  AND ((status::text = 'UNCONFIRMED') = ("confirmTokenHash" IS NOT NULL)));

-- An unconfirmed request holds its address only while its confirmation link is live.
CREATE OR REPLACE FUNCTION trial_slug_unavailable(p_slug text, p_except_request text DEFAULT NULL) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM "Gym" WHERE slug = p_slug)
      OR EXISTS (SELECT 1 FROM "TrialRequest" r WHERE r.slug = p_slug AND r.id IS DISTINCT FROM p_except_request
                   AND (r.status::text IN ('PENDING', 'APPROVED')
                        OR (r.status::text = 'UNCONFIRMED' AND r."confirmExpiresAt" > now())))
$$;

DROP FUNCTION trial_request_create(text, text, text, text, text, text, text, text, text, text);

-- A visitor asks for a trial: the request waits for them to confirm their email (p_confirm_hash,
-- the hash of the link we email). A signed-in user's request goes straight to review, for their
-- own account's email.
CREATE FUNCTION trial_request_create(
  p_gym_name text, p_slug text, p_timezone text, p_currency text, p_plan_code text,
  p_contact_name text, p_email text, p_phone text, p_message text,
  p_city text, p_members_range text, p_locations int, p_heard_from text,
  p_confirm_hash text, p_confirm_expires timestamptz, p_ip text
) RETURNS TABLE (request_id text, status text, email text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
DECLARE
  v_user_id text := app_current_user_id();
  v_email text := NULLIF(lower(btrim(p_email)), '');
  v_plan_id text;
  v_id text := gen_random_uuid()::text;
  v_status text;
BEGIN
  IF v_user_id IS NOT NULL THEN
    SELECT u.email INTO v_email FROM "User" u WHERE u.id = v_user_id;
    IF v_email IS NULL THEN RAISE EXCEPTION 'signup:unknown_user' USING ERRCODE = 'P0001'; END IF;
    v_status := 'PENDING';
  ELSE
    IF p_confirm_hash IS NULL OR p_confirm_expires IS NULL THEN RAISE EXCEPTION 'signup:missing_owner' USING ERRCODE = 'P0001'; END IF;
    v_status := 'UNCONFIRMED';
  END IF;
  IF v_email IS NULL THEN RAISE EXCEPTION 'signup:missing_owner' USING ERRCODE = 'P0001'; END IF;
  SELECT id INTO v_plan_id FROM "PlatformPlan" WHERE code = upper(btrim(p_plan_code)) AND "isActive";
  IF v_plan_id IS NULL THEN RAISE EXCEPTION 'signup:invalid_plan' USING ERRCODE = 'P0001'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('trial-slug:' || p_slug));
  PERFORM pg_advisory_xact_lock(hashtext('trial-email:' || v_email));
  -- An earlier unconfirmed request from this email is replaced (asked again, or mistyped details).
  DELETE FROM "TrialRequest" r WHERE r.email = v_email AND r.status::text = 'UNCONFIRMED';
  IF trial_slug_unavailable(p_slug) THEN RAISE EXCEPTION 'signup:slug_taken' USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM "TrialRequest" r WHERE r.email = v_email AND r.status::text = 'PENDING') THEN
    RAISE EXCEPTION 'trial:already_pending' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO "TrialRequest" (id, "gymName", slug, timezone, currency, "planId", "contactName", email, phone, message,
                              city, "membersRange", locations, "heardFrom", "requestedByUserId", status,
                              "confirmTokenHash", "confirmExpiresAt", "confirmedAt", "confirmSends", ip, "createdAt", "updatedAt")
  VALUES (v_id, btrim(p_gym_name), p_slug, p_timezone, p_currency, v_plan_id,
          COALESCE(NULLIF(btrim(p_contact_name), ''), (SELECT u.name FROM "User" u WHERE u.id = v_user_id)),
          v_email, NULLIF(btrim(p_phone), ''), NULLIF(btrim(p_message), ''),
          NULLIF(btrim(p_city), ''), NULLIF(btrim(p_members_range), ''), p_locations, NULLIF(btrim(p_heard_from), ''), v_user_id,
          v_status::"TrialRequestStatus",
          CASE WHEN v_status = 'UNCONFIRMED' THEN p_confirm_hash END,
          CASE WHEN v_status = 'UNCONFIRMED' THEN p_confirm_expires END,
          CASE WHEN v_status = 'PENDING' THEN now() END,
          CASE WHEN v_status = 'UNCONFIRMED' THEN 1 ELSE 0 END,
          p_ip, now(), now());
  RETURN QUERY SELECT v_id, v_status, v_email;
END $$;
REVOKE ALL ON FUNCTION trial_request_create(text, text, text, text, text, text, text, text, text, text, text, int, text, text, timestamptz, text) FROM PUBLIC;

-- The requester clicks "confirm your email": the request goes to review. Returns it for the
-- "new request" notification.
CREATE FUNCTION trial_request_confirm(p_confirm_hash text)
RETURNS TABLE (request_id text, gym_name text, slug text, plan_name text, contact_name text, email text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
DECLARE r "TrialRequest"%ROWTYPE;
BEGIN
  SELECT * INTO r FROM "TrialRequest" t WHERE t."confirmTokenHash" = p_confirm_hash FOR UPDATE;
  IF NOT FOUND OR r."confirmExpiresAt" <= now() THEN RAISE EXCEPTION 'trial:confirm_invalid' USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM "TrialRequest" t WHERE t.email = r.email AND t.status::text = 'PENDING' AND t.id <> r.id) THEN
    RAISE EXCEPTION 'trial:already_pending' USING ERRCODE = 'P0001';
  END IF;
  UPDATE "TrialRequest" SET status = 'PENDING'::text::"TrialRequestStatus", "confirmTokenHash" = NULL, "confirmExpiresAt" = NULL,
                            "confirmedAt" = now(), "updatedAt" = now()
   WHERE id = r.id;
  RETURN QUERY SELECT r.id, r."gymName", r.slug, (SELECT p.name FROM "PlatformPlan" p WHERE p.id = r."planId"), r."contactName", r.email;
END $$;
REVOKE ALL ON FUNCTION trial_request_confirm(text) FROM PUBLIC;

-- "Didn't get the email?": a fresh confirmation link for a request that is still unconfirmed.
-- At most 5 sends per request (the app also rate-limits per network).
CREATE FUNCTION trial_request_resend_confirm(p_request_id text, p_confirm_hash text, p_confirm_expires timestamptz)
RETURNS TABLE (email text, gym_name text, contact_name text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
DECLARE r "TrialRequest"%ROWTYPE;
BEGIN
  SELECT * INTO r FROM "TrialRequest" t WHERE t.id = p_request_id FOR UPDATE;
  IF NOT FOUND OR r.status::text <> 'UNCONFIRMED' THEN RAISE EXCEPTION 'trial:confirm_invalid' USING ERRCODE = 'P0001'; END IF;
  IF r."confirmSends" >= 5 THEN RAISE EXCEPTION 'trial:too_many_sends' USING ERRCODE = 'P0001'; END IF;
  UPDATE "TrialRequest" SET "confirmTokenHash" = p_confirm_hash, "confirmExpiresAt" = p_confirm_expires,
                            "confirmSends" = r."confirmSends" + 1, "updatedAt" = now()
   WHERE id = r.id;
  RETURN QUERY SELECT r.email, r."gymName", r."contactName";
END $$;
REVOKE ALL ON FUNCTION trial_request_resend_confirm(text, text, timestamptz) FROM PUBLIC;

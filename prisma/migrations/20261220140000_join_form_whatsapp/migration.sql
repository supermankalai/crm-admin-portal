-- Join form: the "Send me updates on WhatsApp" tick (docs/superpowers/specs/2026-12-20-whatsapp-messages-design.md).
DROP FUNCTION app_join_form_submit(text, text, text, text, text, text, text, text, boolean, text, text);

CREATE FUNCTION app_join_form_submit(p_id text, p_gym_id text, p_first text, p_last text, p_phone_enc text, p_phone_bi text,
                                     p_goal text, p_time text, p_consent boolean, p_source text, p_detail text,
                                     p_whatsapp boolean)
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
                      goal, "preferredTime", "marketingConsent", "consentAt", "whatsappUpdates", "createdVia", "updatedAt")
  VALUES (p_id, p_gym_id, left(p_first, 60), left(COALESCE(p_last, ''), 60), p_phone_enc, p_phone_bi, p_source::"LeadSource", left(p_detail, 120),
          p_goal::"LeadGoal", p_time::"LeadPreferredTime", p_consent, CASE WHEN p_consent THEN now() END, COALESCE(p_whatsapp, false), 'JOIN_FORM', now())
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
    UPDATE "Lead" SET "whatsappUpdates" = true, "updatedAt" = now() WHERE id = v_lead;
  END IF;
  RETURN 'resubmitted';
END
$$;
REVOKE ALL ON FUNCTION app_join_form_submit(text, text, text, text, text, text, text, text, boolean, text, text, boolean) FROM PUBLIC;

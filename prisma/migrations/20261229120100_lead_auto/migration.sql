-- Lead follow-ups part 2 (docs/superpowers/specs/2026-12-29-lead-follow-ups-part-2-design.md):
-- automatic WhatsApp to enquiries and trials.

-- ═══════════════════ The lead: agreement, replies and the sequence ═══════════════════
-- whatsappUpdatesAt stays empty on every existing lead: leads that exist at deploy get no lead
-- messages until staff tick the new box (design, Decision 2).
ALTER TABLE "Lead"
  ADD COLUMN "whatsappUpdatesAt" TIMESTAMPTZ(3),
  ADD COLUMN "whatsappUpdatesSource" "WaConsentSource",
  ADD COLUMN "whatsappUpdatesById" TEXT,
  ADD COLUMN "waOptOutAt" TIMESTAMPTZ(3),
  ADD COLUMN "waRepliedAt" TIMESTAMPTZ(3),
  ADD COLUMN "autoOffAt" TIMESTAMPTZ(3),
  ADD COLUMN "autoOffById" TEXT,
  ADD COLUMN "autoStatus" "LeadAutoStatus",
  ADD COLUMN "autoStartedAt" TIMESTAMPTZ(3),
  ADD COLUMN "autoEndedAt" TIMESTAMPTZ(3),
  ADD COLUMN "autoEndReason" TEXT,
  ADD COLUMN "autoShiftDays" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX "Lead_gymId_autoStatus_idx" ON "Lead"("gymId", "autoStatus");
CREATE INDEX "Lead_gymId_whatsappUpdatesAt_idx" ON "Lead"("gymId", "whatsappUpdatesAt");

-- ═══════════════════ Templates: when each message was switched on ═══════════════════
ALTER TABLE "WhatsAppTemplate" ADD COLUMN "enabledAt" TIMESTAMPTZ(3);
UPDATE "WhatsAppTemplate" SET "enabledAt" = now() WHERE enabled;

-- ═══════════════════ The outbox: a row is for a member or a lead ═══════════════════
ALTER TABLE "WhatsAppMessage" ALTER COLUMN "memberId" DROP NOT NULL;
ALTER TABLE "WhatsAppMessage" ADD COLUMN "leadId" TEXT;
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_member_or_lead" CHECK (("memberId" IS NULL) <> ("leadId" IS NULL));
CREATE INDEX "WhatsAppMessage_gymId_leadId_createdAt_idx" ON "WhatsAppMessage"("gymId", "leadId", "createdAt");
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_gymId_leadId_fkey" FOREIGN KEY ("gymId", "leadId") REFERENCES "Lead"("gymId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- ═══════════════════ Join form: record when and how they agreed ═══════════════════
-- A repeat form with the tick moves the time to now: the latest agreement is the one that counts
-- against a STOP (design, Consent: "a fresh tick after an old STOP is honoured").
DROP FUNCTION app_join_form_submit(text, text, text, text, text, text, text, text, boolean, text, text, boolean);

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
                      goal, "preferredTime", "marketingConsent", "consentAt", "whatsappUpdates", "whatsappUpdatesAt",
                      "whatsappUpdatesSource", "createdVia", "updatedAt")
  VALUES (p_id, p_gym_id, left(p_first, 60), left(COALESCE(p_last, ''), 60), p_phone_enc, p_phone_bi, p_source::"LeadSource", left(p_detail, 120),
          p_goal::"LeadGoal", p_time::"LeadPreferredTime", p_consent, CASE WHEN p_consent THEN now() END, COALESCE(p_whatsapp, false),
          CASE WHEN p_whatsapp THEN now() END, CASE WHEN p_whatsapp THEN 'JOIN_FORM'::"WaConsentSource" END, 'JOIN_FORM', now())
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
REVOKE ALL ON FUNCTION app_join_form_submit(text, text, text, text, text, text, text, text, boolean, text, text, boolean) FROM PUBLIC;

-- ═══════════════════ Meta lead forms: the WhatsApp agreement ═══════════════════
-- The agreement time is Meta's created time, the moment the person ticked the box, so leads
-- imported later never start the sequence.
DROP FUNCTION app_meta_lead_create(text, text, text, text, text, text, text, text, text, boolean, text, text, text, text, text, text, text, boolean, timestamptz, boolean);

CREATE FUNCTION app_meta_lead_create(p_event_id text, p_lead_id text, p_first text, p_last text, p_phone_enc text, p_phone_bi text,
                                     p_email text, p_goal text, p_time text, p_consent boolean, p_note_enc text,
                                     p_platform text, p_form_id text, p_ad_id text, p_adset_id text, p_campaign_id text,
                                     p_campaign_name text, p_test boolean, p_created timestamptz, p_bad_phone boolean,
                                     p_whatsapp boolean)
RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
DECLARE
  v_ev "MetaWebhookEvent"%ROWTYPE;
  v_lead text;
  v_where text := CASE WHEN p_platform = 'ig' THEN 'Instagram' ELSE 'Facebook' END;
  v_detail text := CASE WHEN COALESCE(p_campaign_name, '') <> '' THEN ' · ' || left(p_campaign_name, 100) ELSE '' END;
  v_agreed timestamptz := COALESCE(p_created, now());
BEGIN
  SELECT * INTO v_ev FROM "MetaWebhookEvent" WHERE id = p_event_id AND status = 'PROCESSING' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'meta event % is not being processed', p_event_id;
  END IF;

  SELECT id INTO v_lead FROM "Lead" WHERE "gymId" = v_ev."gymId" AND "metaLeadId" = v_ev."leadgenId";
  IF v_lead IS NOT NULL THEN
    UPDATE "MetaWebhookEvent" SET status = 'DONE', "leadId" = v_lead, "lastError" = NULL WHERE id = p_event_id;
    RETURN 'exists';
  END IF;

  SELECT id INTO v_lead FROM "Lead"
   WHERE "gymId" = v_ev."gymId" AND "phoneBlindIndex" = p_phone_bi AND stage IN ('NEW', 'CONTACTED', 'TRIAL_BOOKED', 'TRIAL_VISITED');
  IF v_lead IS NOT NULL THEN
    INSERT INTO "LeadActivity" (id, "gymId", "leadId", kind, automatic, body, "updatedAt")
    VALUES (gen_random_uuid()::text, v_ev."gymId", v_lead, 'META_REPEAT', true, 'Enquired again via ' || v_where || ' lead ad' || v_detail, now());
    -- Credit the ad when the open lead has none yet (no stage change, so nothing is sent for it now).
    UPDATE "Lead"
       SET "metaLeadId" = v_ev."leadgenId", "metaFormId" = p_form_id, "metaAdId" = p_ad_id, "metaAdsetId" = p_adset_id,
           "metaCampaignId" = p_campaign_id, "metaCampaignName" = left(p_campaign_name, 120), "metaPlatform" = p_platform, "updatedAt" = now()
     WHERE id = v_lead AND "metaLeadId" IS NULL AND NOT p_test;
    IF p_consent THEN
      UPDATE "Lead" SET "marketingConsent" = true, "consentAt" = COALESCE("consentAt", now()) WHERE id = v_lead;
    END IF;
    -- The latest agreement counts (an imported old form never moves it back).
    IF p_whatsapp THEN
      UPDATE "Lead" SET "whatsappUpdates" = true, "whatsappUpdatesSource" = 'META_FORM', "whatsappUpdatesById" = NULL,
                        "whatsappUpdatesAt" = v_agreed, "updatedAt" = now()
       WHERE id = v_lead AND ("whatsappUpdatesAt" IS NULL OR "whatsappUpdatesAt" < v_agreed);
    END IF;
    UPDATE "MetaWebhookEvent" SET status = 'DONE', "leadId" = v_lead, "lastError" = NULL WHERE id = p_event_id;
    RETURN 'repeat';
  END IF;

  INSERT INTO "Lead" (id, "gymId", "firstName", "lastName", "phoneEnc", "phoneBlindIndex", email, source, "sourceDetail", goal, "preferredTime",
                      "noteEnc", "marketingConsent", "consentAt", "whatsappUpdates", "whatsappUpdatesAt", "whatsappUpdatesSource",
                      "createdVia", "createdAt", "updatedAt", "newNotifiedAt",
                      "metaLeadId", "metaFormId", "metaAdId", "metaAdsetId", "metaCampaignId", "metaCampaignName", "metaPlatform", "metaTest")
  VALUES (p_lead_id, v_ev."gymId", left(p_first, 60), left(COALESCE(p_last, ''), 60), p_phone_enc, p_phone_bi, left(p_email, 200),
          CASE WHEN p_platform = 'ig' THEN 'INSTAGRAM' ELSE 'FACEBOOK' END::"LeadSource", NULLIF(left(p_campaign_name, 120), ''),
          p_goal::"LeadGoal", p_time::"LeadPreferredTime", p_note_enc, p_consent, CASE WHEN p_consent THEN now() END,
          COALESCE(p_whatsapp, false), CASE WHEN p_whatsapp THEN v_agreed END, CASE WHEN p_whatsapp THEN 'META_FORM'::"WaConsentSource" END,
          'META', COALESCE(p_created, now()), now(), CASE WHEN v_ev."viaImport" THEN now() END,
          v_ev."leadgenId", p_form_id, p_ad_id, p_adset_id, p_campaign_id, left(p_campaign_name, 120), p_platform, p_test);
  INSERT INTO "LeadActivity" (id, "gymId", "leadId", kind, automatic, body, "updatedAt")
  VALUES (gen_random_uuid()::text, v_ev."gymId", p_lead_id, 'META_RECEIVED', true, 'From ' || v_where || ' lead ad' || v_detail, now());
  IF p_bad_phone THEN
    INSERT INTO "LeadActivity" (id, "gymId", "leadId", kind, automatic, body, "updatedAt")
    VALUES (gen_random_uuid()::text, v_ev."gymId", p_lead_id, 'NOTE', true, 'Check this number: it doesn''t look like a mobile number', now());
  END IF;
  UPDATE "MetaWebhookEvent" SET status = 'DONE', "leadId" = p_lead_id, "lastError" = NULL WHERE id = p_event_id;
  UPDATE "MetaConnection" SET "lastLeadAt" = now() WHERE "gymId" = v_ev."gymId";
  RETURN 'created';
END
$$;
REVOKE ALL ON FUNCTION app_meta_lead_create(text, text, text, text, text, text, text, text, text, boolean, text, text, text, text, text, text, text, boolean, timestamptz, boolean, boolean) FROM PUBLIC;

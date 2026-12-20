-- CreateEnum
CREATE TYPE "MetaConnectionStatus" AS ENUM ('CONNECTED', 'NEEDS_RECONNECT', 'DISCONNECTED');

-- CreateEnum
CREATE TYPE "MetaEventStatus" AS ENUM ('PENDING', 'PROCESSING', 'DONE', 'SKIPPED', 'FAILED');

-- CreateEnum
CREATE TYPE "MetaSendStatus" AS ENUM ('PENDING', 'SENT', 'FAILED', 'EXPIRED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "LeadActivityKind" ADD VALUE 'META_RECEIVED';
ALTER TYPE "LeadActivityKind" ADD VALUE 'META_REPEAT';

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'META_RECONNECT';

-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "metaAdId" TEXT,
ADD COLUMN     "metaAdsetId" TEXT,
ADD COLUMN     "metaCampaignId" TEXT,
ADD COLUMN     "metaCampaignName" TEXT,
ADD COLUMN     "metaFormId" TEXT,
ADD COLUMN     "metaLeadId" TEXT,
ADD COLUMN     "metaPlatform" TEXT,
ADD COLUMN     "metaTest" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "MetaConnection" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "status" "MetaConnectionStatus" NOT NULL DEFAULT 'CONNECTED',
    "statusReason" TEXT,
    "statusChangedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "pageId" TEXT NOT NULL,
    "pageName" TEXT NOT NULL,
    "pageTokenEnc" TEXT,
    "userTokenEnc" TEXT,
    "instagramId" TEXT,
    "instagramUsername" TEXT,
    "adAccountId" TEXT,
    "adAccountName" TEXT,
    "adAccountCurrency" TEXT,
    "datasetId" TEXT,
    "datasetName" TEXT,
    "connectedById" TEXT NOT NULL,
    "connectedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "importFrom" TIMESTAMPTZ(3),
    "lastLeadAt" TIMESTAMPTZ(3),
    "lastPollAt" TIMESTAMPTZ(3),
    "lastSpendSyncAt" TIMESTAMPTZ(3),
    "lastSpendRefreshAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MetaConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MetaLeadForm" (
    "gymId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "connectionId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "newestLeadAt" TIMESTAMPTZ(3),
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MetaLeadForm_pkey" PRIMARY KEY ("gymId","id")
);

-- CreateTable
CREATE TABLE "MetaWebhookEvent" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "leadgenId" TEXT NOT NULL,
    "pageId" TEXT NOT NULL,
    "formId" TEXT,
    "adId" TEXT,
    "metaCreatedAt" TIMESTAMPTZ(3),
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "MetaEventStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextTryAt" TIMESTAMPTZ(3),
    "lastError" TEXT,
    "leadId" TEXT,
    "viaImport" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "MetaWebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MetaConversionEvent" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "metaLeadId" TEXT NOT NULL,
    "eventName" TEXT NOT NULL,
    "eventTime" TIMESTAMPTZ(3) NOT NULL,
    "valueMinor" INTEGER,
    "currency" TEXT,
    "status" "MetaSendStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextTryAt" TIMESTAMPTZ(3),
    "sentAt" TIMESTAMPTZ(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MetaConversionEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MetaAdSpendDaily" (
    "gymId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "adId" TEXT NOT NULL,
    "adName" TEXT NOT NULL,
    "adsetId" TEXT NOT NULL,
    "adsetName" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "campaignName" TEXT NOT NULL,
    "spendMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "impressions" INTEGER NOT NULL,
    "clicks" INTEGER NOT NULL,
    "metaLeads" INTEGER NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MetaAdSpendDaily_pkey" PRIMARY KEY ("gymId","date","adId")
);

-- CreateTable
CREATE TABLE "MetaConnectPending" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "dataEnc" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MetaConnectPending_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MetaDeletionRequest" (
    "code" TEXT NOT NULL,
    "userHash" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MetaDeletionRequest_pkey" PRIMARY KEY ("code")
);

-- CreateIndex
CREATE UNIQUE INDEX "MetaConnection_gymId_key" ON "MetaConnection"("gymId");

-- CreateIndex
CREATE INDEX "MetaConnection_pageId_idx" ON "MetaConnection"("pageId");

-- CreateIndex
CREATE UNIQUE INDEX "MetaConnection_gymId_id_key" ON "MetaConnection"("gymId", "id");

-- CreateIndex
CREATE INDEX "MetaWebhookEvent_status_nextTryAt_idx" ON "MetaWebhookEvent"("status", "nextTryAt");

-- CreateIndex
CREATE UNIQUE INDEX "MetaWebhookEvent_gymId_leadgenId_key" ON "MetaWebhookEvent"("gymId", "leadgenId");

-- CreateIndex
CREATE INDEX "MetaConversionEvent_status_nextTryAt_idx" ON "MetaConversionEvent"("status", "nextTryAt");

-- CreateIndex
CREATE INDEX "MetaConversionEvent_gymId_createdAt_idx" ON "MetaConversionEvent"("gymId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "MetaConversionEvent_leadId_eventName_key" ON "MetaConversionEvent"("leadId", "eventName");

-- CreateIndex
CREATE INDEX "MetaAdSpendDaily_gymId_campaignId_idx" ON "MetaAdSpendDaily"("gymId", "campaignId");

-- CreateIndex
CREATE UNIQUE INDEX "MetaConnectPending_gymId_userId_key" ON "MetaConnectPending"("gymId", "userId");

-- CreateIndex
CREATE INDEX "Lead_gymId_metaCampaignId_idx" ON "Lead"("gymId", "metaCampaignId");

-- CreateIndex
CREATE UNIQUE INDEX "Lead_gymId_metaLeadId_key" ON "Lead"("gymId", "metaLeadId");

-- AddForeignKey
ALTER TABLE "MetaConnection" ADD CONSTRAINT "MetaConnection_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MetaLeadForm" ADD CONSTRAINT "MetaLeadForm_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MetaLeadForm" ADD CONSTRAINT "MetaLeadForm_gymId_connectionId_fkey" FOREIGN KEY ("gymId", "connectionId") REFERENCES "MetaConnection"("gymId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MetaWebhookEvent" ADD CONSTRAINT "MetaWebhookEvent_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MetaConversionEvent" ADD CONSTRAINT "MetaConversionEvent_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MetaConversionEvent" ADD CONSTRAINT "MetaConversionEvent_gymId_leadId_fkey" FOREIGN KEY ("gymId", "leadId") REFERENCES "Lead"("gymId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "MetaAdSpendDaily" ADD CONSTRAINT "MetaAdSpendDaily_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MetaConnectPending" ADD CONSTRAINT "MetaConnectPending_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ═══════════════════ Meta connect: security (docs/MARKETING_META.md) ═══════════════════

-- A Facebook Page feeds one gym at a time (disconnected rows don't count).
CREATE UNIQUE INDEX "MetaConnection_live_page_key" ON "MetaConnection"("pageId") WHERE "status" <> 'DISCONNECTED';

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['MetaConnection', 'MetaLeadForm', 'MetaWebhookEvent', 'MetaConversionEvent', 'MetaAdSpendDaily', 'MetaConnectPending'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_read ON %I FOR SELECT USING ("gymId" = app_current_gym_id() AND (SELECT app_can_access_current_gym()))', t);
    EXECUTE format('CREATE POLICY tenant_insert ON %I FOR INSERT WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()))', t);
    EXECUTE format('CREATE POLICY tenant_update ON %I FOR UPDATE USING ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym())) WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()))', t);
    EXECUTE format('CREATE POLICY tenant_delete ON %I FOR DELETE USING ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()))', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION forbid_gym_change()', t || '_gym_immutable', t);
  END LOOP;
END $$;

-- What Meta granted in the connect window belongs to the person who opened it.
DROP POLICY tenant_read ON "MetaConnectPending";
CREATE POLICY tenant_read ON "MetaConnectPending" FOR SELECT
  USING ("gymId" = app_current_gym_id() AND "userId" = app_current_user_id() AND (SELECT app_is_staff_of_current_gym()));

-- The platform admin's gyms list shows each gym's Meta status.
CREATE POLICY platform_admin_read ON "MetaConnection" FOR SELECT USING ((SELECT app_is_platform_admin()));

-- Platform table, reached only through the functions below.
ALTER TABLE "MetaDeletionRequest" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MetaDeletionRequest" FORCE ROW LEVEL SECURITY;

-- ═══════════════════ The webhook (no signed-in user) ═══════════════════
-- Meta's webhook and the after-response processing have no gym session, so they work only through
-- these narrow functions, like the join page and /iclock. The jobs worker (owner role) calls the same.

-- Stores Meta's "new lead" notice for the gym whose connection has this Page. Returns the new
-- event's id when it should be processed; NULL for a repeat, an unknown Page, or a gym that can't
-- take leads now (stored as SKIPPED).
CREATE FUNCTION app_meta_webhook_store(p_page_id text, p_leadgen_id text, p_form_id text, p_ad_id text, p_created timestamptz)
RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
DECLARE
  v_gym text;
  v_ok boolean;
  v_id text;
BEGIN
  SELECT c."gymId", g.status::text IN ('ACTIVE', 'TRIAL') AND COALESCE(p."featureMarketing", false)
    INTO v_gym, v_ok
    FROM "MetaConnection" c
    JOIN "Gym" g ON g.id = c."gymId"
    LEFT JOIN "GymSubscription" s ON s."gymId" = g.id
    LEFT JOIN "PlatformPlan" p ON p.id = s."planId"
   WHERE c."pageId" = p_page_id AND c.status IN ('CONNECTED', 'NEEDS_RECONNECT');
  IF v_gym IS NULL OR p_leadgen_id IS NULL OR p_leadgen_id !~ '^\d{1,40}$' THEN
    RETURN NULL;
  END IF;
  INSERT INTO "MetaWebhookEvent" (id, "gymId", "leadgenId", "pageId", "formId", "adId", "metaCreatedAt", status, "nextTryAt")
  VALUES (gen_random_uuid()::text, v_gym, p_leadgen_id, p_page_id, left(p_form_id, 40), left(p_ad_id, 40), p_created,
          CASE WHEN v_ok THEN 'PENDING' ELSE 'SKIPPED' END::"MetaEventStatus", now())
  ON CONFLICT ("gymId", "leadgenId") DO NOTHING
  RETURNING id INTO v_id;
  RETURN CASE WHEN v_ok THEN v_id END;
END
$$;
REVOKE ALL ON FUNCTION app_meta_webhook_store(text, text, text, text, timestamptz) FROM PUBLIC;

-- Takes an event for processing (once): only while the gym is active, has the feature and is
-- connected. Returns what processing needs, including the encrypted Page token.
CREATE FUNCTION app_meta_event_claim(p_event_id text)
RETURNS TABLE (gym_id text, connection_id text, page_id text, page_token_enc text, leadgen_id text, via_import boolean,
               timezone text, received_at timestamptz, attempts integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
BEGIN
  RETURN QUERY
  UPDATE "MetaWebhookEvent" e
     SET status = 'PROCESSING', attempts = e.attempts + 1
    FROM "MetaConnection" c, "Gym" g
    LEFT JOIN "GymSubscription" s ON s."gymId" = g.id
    LEFT JOIN "PlatformPlan" p ON p.id = s."planId"
   WHERE e.id = p_event_id
     AND (e.status = 'PENDING' OR (e.status = 'FAILED' AND e."nextTryAt" IS NOT NULL AND e."nextTryAt" <= now()))
     AND c."gymId" = e."gymId" AND c.status = 'CONNECTED' AND c."pageTokenEnc" IS NOT NULL
     AND g.id = e."gymId" AND g.status::text IN ('ACTIVE', 'TRIAL') AND COALESCE(p."featureMarketing", false)
  RETURNING e."gymId", c.id, c."pageId", c."pageTokenEnc", e."leadgenId", e."viaImport", g.timezone, e."receivedAt", e.attempts - 1;
END
$$;
REVOKE ALL ON FUNCTION app_meta_event_claim(text) FROM PUBLIC;

-- Creates the lead for a claimed event, or (an open lead already has the phone) adds history to it.
-- Idempotent per Meta lead. Returns 'created', 'repeat' or 'exists'.
CREATE FUNCTION app_meta_lead_create(p_event_id text, p_lead_id text, p_first text, p_last text, p_phone_enc text, p_phone_bi text,
                                     p_email text, p_goal text, p_time text, p_consent boolean, p_note_enc text,
                                     p_platform text, p_form_id text, p_ad_id text, p_adset_id text, p_campaign_id text,
                                     p_campaign_name text, p_test boolean, p_created timestamptz, p_bad_phone boolean)
RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
DECLARE
  v_ev "MetaWebhookEvent"%ROWTYPE;
  v_lead text;
  v_where text := CASE WHEN p_platform = 'ig' THEN 'Instagram' ELSE 'Facebook' END;
  v_detail text := CASE WHEN COALESCE(p_campaign_name, '') <> '' THEN ' · ' || left(p_campaign_name, 100) ELSE '' END;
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
    UPDATE "MetaWebhookEvent" SET status = 'DONE', "leadId" = v_lead, "lastError" = NULL WHERE id = p_event_id;
    RETURN 'repeat';
  END IF;

  INSERT INTO "Lead" (id, "gymId", "firstName", "lastName", "phoneEnc", "phoneBlindIndex", email, source, "sourceDetail", goal, "preferredTime",
                      "noteEnc", "marketingConsent", "consentAt", "createdVia", "createdAt", "updatedAt", "newNotifiedAt",
                      "metaLeadId", "metaFormId", "metaAdId", "metaAdsetId", "metaCampaignId", "metaCampaignName", "metaPlatform", "metaTest")
  VALUES (p_lead_id, v_ev."gymId", left(p_first, 60), left(COALESCE(p_last, ''), 60), p_phone_enc, p_phone_bi, left(p_email, 200),
          CASE WHEN p_platform = 'ig' THEN 'INSTAGRAM' ELSE 'FACEBOOK' END::"LeadSource", NULLIF(left(p_campaign_name, 120), ''),
          p_goal::"LeadGoal", p_time::"LeadPreferredTime", p_note_enc, p_consent, CASE WHEN p_consent THEN now() END, 'META',
          COALESCE(p_created, now()), now(), CASE WHEN v_ev."viaImport" THEN now() END,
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
REVOKE ALL ON FUNCTION app_meta_lead_create(text, text, text, text, text, text, text, text, text, boolean, text, text, text, text, text, text, text, boolean, timestamptz, boolean) FROM PUBLIC;

CREATE FUNCTION app_meta_event_skip(p_event_id text, p_reason text)
RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
  UPDATE "MetaWebhookEvent" SET status = 'SKIPPED', "lastError" = left(p_reason, 300), "nextTryAt" = NULL
   WHERE id = p_event_id AND status = 'PROCESSING';
$$;
REVOKE ALL ON FUNCTION app_meta_event_skip(text, text) FROM PUBLIC;

-- A failed attempt: retry at p_next_try (NULL = give up). p_reconnect: Meta refused the token, so
-- the gym must reconnect (processing pauses until it does).
CREATE FUNCTION app_meta_event_fail(p_event_id text, p_error text, p_next_try timestamptz, p_reconnect boolean)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
DECLARE
  v_gym text;
BEGIN
  UPDATE "MetaWebhookEvent" SET status = 'FAILED', "lastError" = left(p_error, 300), "nextTryAt" = p_next_try
   WHERE id = p_event_id AND status = 'PROCESSING'
  RETURNING "gymId" INTO v_gym;
  IF v_gym IS NOT NULL AND p_reconnect THEN
    UPDATE "MetaConnection" SET status = 'NEEDS_RECONNECT', "statusReason" = left(p_error, 300), "statusChangedAt" = now()
     WHERE "gymId" = v_gym AND status = 'CONNECTED';
  END IF;
END
$$;
REVOKE ALL ON FUNCTION app_meta_event_fail(text, text, timestamptz, boolean) FROM PUBLIC;

-- Meta's data-deletion callback: FitCRM keeps no Facebook profile data, so it only records the request.
CREATE FUNCTION app_meta_deletion_record(p_user_hash text, p_code text)
RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
  INSERT INTO "MetaDeletionRequest" (code, "userHash") VALUES (left(p_code, 40), left(p_user_hash, 128)) ON CONFLICT DO NOTHING;
$$;
REVOKE ALL ON FUNCTION app_meta_deletion_record(text, text) FROM PUBLIC;

CREATE FUNCTION app_meta_deletion_lookup(p_code text)
RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
  SELECT "createdAt" FROM "MetaDeletionRequest" WHERE code = p_code;
$$;
REVOKE ALL ON FUNCTION app_meta_deletion_lookup(text) FROM PUBLIC;

-- ═══════════════════ Stage events for Meta (Conversions API for CRM) ═══════════════════
-- Every stage a Meta lead reaches is queued once, whoever moved it: staff, a sale, the join page
-- or a fingerprint punch (device context), so the trigger runs as its owner.

CREATE FUNCTION app_meta_enqueue_stage()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
DECLARE
  v_name text;
  v_time timestamptz;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.stage IS NOT DISTINCT FROM NEW.stage THEN
    RETURN NULL;
  END IF;
  v_name := CASE NEW.stage::text
    WHEN 'NEW' THEN 'lead' WHEN 'CONTACTED' THEN 'contacted' WHEN 'TRIAL_BOOKED' THEN 'trial_booked'
    WHEN 'TRIAL_VISITED' THEN 'trial_visited' WHEN 'JOINED' THEN 'joined' END;
  IF v_name IS NULL THEN
    RETURN NULL;
  END IF;
  v_time := CASE NEW.stage::text
    WHEN 'NEW' THEN NEW."createdAt"
    WHEN 'TRIAL_VISITED' THEN COALESCE(NEW."trialVisitedAt", now())
    WHEN 'JOINED' THEN COALESCE(NEW."joinedAt", now())
    ELSE now() END;
  INSERT INTO "MetaConversionEvent" (id, "gymId", "leadId", "metaLeadId", "eventName", "eventTime", "valueMinor", currency, status, "nextTryAt")
  SELECT gen_random_uuid()::text, NEW."gymId", NEW.id, NEW."metaLeadId", v_name, v_time,
         CASE WHEN v_name = 'joined' THEN NEW."joinedAmountMinor" END,
         CASE WHEN v_name = 'joined' THEN g.currency END,
         CASE WHEN v_time < now() - interval '6 days' THEN 'EXPIRED' ELSE 'PENDING' END::"MetaSendStatus",
         now()
    FROM "Gym" g WHERE g.id = NEW."gymId"
  ON CONFLICT ("leadId", "eventName") DO NOTHING;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION app_meta_enqueue_stage() FROM PUBLIC;

CREATE TRIGGER meta_lead_stage_event
  AFTER INSERT OR UPDATE OF stage ON "Lead"
  FOR EACH ROW WHEN (NEW."metaLeadId" IS NOT NULL AND NOT NEW."metaTest")
  EXECUTE FUNCTION app_meta_enqueue_stage();

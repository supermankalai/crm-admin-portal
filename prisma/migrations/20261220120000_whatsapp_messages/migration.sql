-- CreateEnum
CREATE TYPE "WaConnectionStatus" AS ENUM ('CONNECTED', 'PAYMENT_NEEDED', 'NEEDS_RECONNECT', 'DISCONNECTED');

-- CreateEnum
CREATE TYPE "WaKind" AS ENUM ('WELCOME', 'EXPIRING', 'EXPIRED', 'PAYMENT');

-- CreateEnum
CREATE TYPE "WaTemplateStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "WaMessageStatus" AS ENUM ('QUEUED', 'SENDING', 'SENT', 'DELIVERED', 'READ', 'FAILED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "WaConsentSource" AS ENUM ('STAFF', 'BULK', 'JOIN_FORM', 'STOP_REPLY');

-- CreateEnum
CREATE TYPE "WaEventStatus" AS ENUM ('PENDING', 'DONE', 'FAILED');

-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'WHATSAPP_ATTENTION';

-- AlterTable
ALTER TABLE "Lead" ADD COLUMN     "whatsappUpdates" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Member" ADD COLUMN     "whatsappOptIn" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "whatsappOptInAt" TIMESTAMPTZ(3),
ADD COLUMN     "whatsappOptInById" TEXT,
ADD COLUMN     "whatsappOptInSource" "WaConsentSource",
ADD COLUMN     "whatsappOptOutAt" TIMESTAMPTZ(3),
ADD COLUMN     "whatsappOptOutSource" "WaConsentSource";

-- CreateTable
CREATE TABLE "WhatsAppConnection" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "status" "WaConnectionStatus" NOT NULL DEFAULT 'CONNECTED',
    "statusReason" TEXT,
    "statusChangedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "businessId" TEXT,
    "wabaId" TEXT NOT NULL,
    "phoneNumberId" TEXT NOT NULL,
    "displayPhone" TEXT NOT NULL,
    "verifiedName" TEXT NOT NULL,
    "quality" TEXT,
    "nameStatus" TEXT,
    "limitTier" TEXT,
    "currency" TEXT,
    "coexistence" BOOLEAN NOT NULL DEFAULT false,
    "tokenEnc" TEXT,
    "pinEnc" TEXT,
    "connectedById" TEXT NOT NULL,
    "connectedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "pausedUntil" TIMESTAMPTZ(3),
    "lastHealthAt" TIMESTAMPTZ(3),
    "lastTemplatePollAt" TIMESTAMPTZ(3),
    "lastUsageSyncAt" TIMESTAMPTZ(3),
    "lastUsageRefreshAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "WhatsAppConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppTemplate" (
    "gymId" TEXT NOT NULL,
    "kind" "WaKind" NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "daysBefore" INTEGER NOT NULL DEFAULT 3,
    "liveName" TEXT,
    "liveId" TEXT,
    "liveBody" TEXT,
    "liveCategory" TEXT,
    "liveBlocked" BOOLEAN NOT NULL DEFAULT false,
    "liveVersion" INTEGER NOT NULL DEFAULT 0,
    "pendingName" TEXT,
    "pendingId" TEXT,
    "pendingBody" TEXT,
    "pendingStatus" "WaTemplateStatus",
    "rejectReason" TEXT,
    "submittedAt" TIMESTAMPTZ(3),
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "WhatsAppTemplate_pkey" PRIMARY KEY ("gymId","kind")
);

-- CreateTable
CREATE TABLE "WhatsAppMessage" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "kind" "WaKind" NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "templateName" TEXT,
    "bodyEnc" TEXT,
    "paramsEnc" TEXT NOT NULL,
    "status" "WaMessageStatus" NOT NULL DEFAULT 'QUEUED',
    "statusReason" TEXT,
    "waMessageId" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextTryAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notAfter" TIMESTAMPTZ(3) NOT NULL,
    "errorCode" INTEGER,
    "errorText" TEXT,
    "sendingAt" TIMESTAMPTZ(3),
    "sentAt" TIMESTAMPTZ(3),
    "deliveredAt" TIMESTAMPTZ(3),
    "readAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "WhatsAppMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppUsageDaily" (
    "gymId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "category" TEXT NOT NULL,
    "volume" INTEGER NOT NULL,
    "costMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "WhatsAppUsageDaily_pkey" PRIMARY KEY ("gymId","date","category")
);

-- CreateTable
CREATE TABLE "WhatsAppWebhookEvent" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "WaEventStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsAppWebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppConnection_gymId_key" ON "WhatsAppConnection"("gymId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppConnection_phoneNumberId_key" ON "WhatsAppConnection"("phoneNumberId");

-- CreateIndex
CREATE INDEX "WhatsAppConnection_wabaId_idx" ON "WhatsAppConnection"("wabaId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppConnection_gymId_id_key" ON "WhatsAppConnection"("gymId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppMessage_waMessageId_key" ON "WhatsAppMessage"("waMessageId");

-- CreateIndex
CREATE INDEX "WhatsAppMessage_status_nextTryAt_idx" ON "WhatsAppMessage"("status", "nextTryAt");

-- CreateIndex
CREATE INDEX "WhatsAppMessage_gymId_memberId_createdAt_idx" ON "WhatsAppMessage"("gymId", "memberId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppMessage_gymId_dedupeKey_key" ON "WhatsAppMessage"("gymId", "dedupeKey");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppMessage_gymId_id_key" ON "WhatsAppMessage"("gymId", "id");

-- CreateIndex
CREATE INDEX "WhatsAppWebhookEvent_status_receivedAt_idx" ON "WhatsAppWebhookEvent"("status", "receivedAt");

-- AddForeignKey
ALTER TABLE "WhatsAppConnection" ADD CONSTRAINT "WhatsAppConnection_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppTemplate" ADD CONSTRAINT "WhatsAppTemplate_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_gymId_memberId_fkey" FOREIGN KEY ("gymId", "memberId") REFERENCES "Member"("gymId", "id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "WhatsAppUsageDaily" ADD CONSTRAINT "WhatsAppUsageDaily_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppWebhookEvent" ADD CONSTRAINT "WhatsAppWebhookEvent_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ═══════════════════ Row-level security ═══════════════════
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['WhatsAppConnection', 'WhatsAppTemplate', 'WhatsAppMessage', 'WhatsAppUsageDaily', 'WhatsAppWebhookEvent'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_read ON %I FOR SELECT USING ("gymId" = app_current_gym_id() AND (SELECT app_can_access_current_gym()))', t);
    EXECUTE format('CREATE POLICY tenant_insert ON %I FOR INSERT WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()))', t);
    EXECUTE format('CREATE POLICY tenant_update ON %I FOR UPDATE USING ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym())) WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()))', t);
    EXECUTE format('CREATE POLICY tenant_delete ON %I FOR DELETE USING ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()))', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION forbid_gym_change()', t || '_gym_immutable', t);
  END LOOP;
END $$;

-- The platform admin's gyms list may show each gym's WhatsApp status.
CREATE POLICY platform_admin_read ON "WhatsAppConnection" FOR SELECT USING ((SELECT app_is_platform_admin()));

-- ═══════════════════ The webhook (no signed-in user) ═══════════════════
-- Meta's WhatsApp webhook has no gym session: it stores each notice through this function only, for
-- the gym whose connection has that phone number (else that WhatsApp account). The jobs worker
-- (owner role) processes the stored notices. Returns the new event's id, or NULL when no gym matches.
CREATE FUNCTION app_wa_webhook_store(p_phone_number_id text, p_waba_id text, p_field text, p_payload jsonb)
RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
DECLARE
  v_gym text;
  v_id text;
BEGIN
  IF p_field IS NULL OR p_field !~ '^[a-z_]{1,60}$' THEN
    RETURN NULL;
  END IF;
  SELECT c."gymId" INTO v_gym FROM "WhatsAppConnection" c
   WHERE c.status <> 'DISCONNECTED' AND p_phone_number_id IS NOT NULL AND c."phoneNumberId" = p_phone_number_id;
  IF v_gym IS NULL THEN
    SELECT c."gymId" INTO v_gym FROM "WhatsAppConnection" c
     WHERE c.status <> 'DISCONNECTED' AND p_waba_id IS NOT NULL AND c."wabaId" = p_waba_id
     ORDER BY c."connectedAt" DESC LIMIT 1;
  END IF;
  IF v_gym IS NULL THEN
    RETURN NULL;
  END IF;
  INSERT INTO "WhatsAppWebhookEvent" (id, "gymId", field, payload)
  VALUES (gen_random_uuid()::text, v_gym, p_field, COALESCE(p_payload, '{}'::jsonb))
  RETURNING id INTO v_id;
  RETURN v_id;
END
$$;
REVOKE ALL ON FUNCTION app_wa_webhook_store(text, text, text, jsonb) FROM PUBLIC;

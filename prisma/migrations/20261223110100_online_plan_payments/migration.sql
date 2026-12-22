-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "isTest" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Membership" ADD COLUMN     "isTest" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "MembershipPlan" ADD COLUMN     "sellOnline" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "isTest" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "recordedById" DROP NOT NULL;

-- AlterTable
ALTER TABLE "PlatformPlan" ADD COLUMN     "featureOnlinePayments" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "OnlinePaymentSettings" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "keyId" TEXT NOT NULL,
    "keySecretEnc" TEXT NOT NULL,
    "webhookSecretEnc" TEXT NOT NULL,
    "testMode" BOOLEAN NOT NULL,
    "prevKeyId" TEXT,
    "prevKeySecretEnc" TEXT,
    "prevWebhookSecretEnc" TEXT,
    "prevRetireAt" TIMESTAMPTZ(3),
    "lastWebhookAt" TIMESTAMPTZ(3),
    "updatedById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "OnlinePaymentSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OnlinePlanPurchase" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "planName" TEXT NOT NULL,
    "subtotalMinor" INTEGER NOT NULL,
    "taxMinor" INTEGER NOT NULL,
    "totalMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "keyId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "paymentId" TEXT,
    "status" "OnlinePurchaseStatus" NOT NULL DEFAULT 'CREATED',
    "testMode" BOOLEAN NOT NULL,
    "applyError" TEXT,
    "failureReason" TEXT,
    "membershipId" TEXT,
    "invoiceId" TEXT,
    "paymentRecordId" TEXT,
    "paidAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "OnlinePlanPurchase_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OnlinePaymentSettings_gymId_key" ON "OnlinePaymentSettings"("gymId");

-- CreateIndex
CREATE INDEX "OnlinePlanPurchase_gymId_memberId_status_createdAt_idx" ON "OnlinePlanPurchase"("gymId", "memberId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "OnlinePlanPurchase_gymId_status_createdAt_idx" ON "OnlinePlanPurchase"("gymId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "OnlinePlanPurchase_gymId_id_key" ON "OnlinePlanPurchase"("gymId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "OnlinePlanPurchase_gymId_orderId_key" ON "OnlinePlanPurchase"("gymId", "orderId");

-- AddForeignKey
ALTER TABLE "OnlinePaymentSettings" ADD CONSTRAINT "OnlinePaymentSettings_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlinePlanPurchase" ADD CONSTRAINT "OnlinePlanPurchase_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlinePlanPurchase" ADD CONSTRAINT "OnlinePlanPurchase_gymId_memberId_fkey" FOREIGN KEY ("gymId", "memberId") REFERENCES "Member"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlinePlanPurchase" ADD CONSTRAINT "OnlinePlanPurchase_gymId_planId_fkey" FOREIGN KEY ("gymId", "planId") REFERENCES "MembershipPlan"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ═══════════════════════════ Online plan payments: rules ═══════════════════════════

-- Only an online payment (the member paid in the app) may have no staff member recording it.
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_recorded_by" CHECK ("recordedById" IS NOT NULL OR method = 'ONLINE');

ALTER TABLE "OnlinePlanPurchase"
  ADD CONSTRAINT "OnlinePlanPurchase_values" CHECK (
    "totalMinor" >= 100 AND "subtotalMinor" >= 0 AND "taxMinor" >= 0 AND "subtotalMinor" + "taxMinor" = "totalMinor"
    AND ((status = 'PAID') = ("paidAt" IS NOT NULL AND "membershipId" IS NOT NULL AND "paymentId" IS NOT NULL)));

-- ═══════════════════════════ Online plan payments: data access ═══════════════════════════

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['OnlinePaymentSettings', 'OnlinePlanPurchase'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_read ON %I FOR SELECT USING ("gymId" = app_current_gym_id() AND (SELECT app_can_access_current_gym()))', t);
    EXECUTE format('CREATE POLICY tenant_insert ON %I FOR INSERT WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()))', t);
    EXECUTE format('CREATE POLICY tenant_update ON %I FOR UPDATE
      USING ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()))
      WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()))', t);
    EXECUTE format('CREATE POLICY tenant_delete ON %I FOR DELETE USING ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()))', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION forbid_gym_change()', t || '_gym_immutable', t);
  END LOOP;
END $$;

-- Members and Razorpay can't write memberships, invoices or payments. After the server has verified
-- the caller (member token, signed pay link + checkout signature, or webhook HMAC) it does the
-- purchase work as the gym's owner: this returns who that is, and only for gyms that have set up
-- online payments. It reveals nothing else.
CREATE FUNCTION app_online_pay_owner(p_gym text)
RETURNS TABLE(user_id text, name text, email text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
  SELECT u.id, u.name, coalesce(u.email, '')
    FROM "StaffMember" s
    JOIN "User" u ON u.id = s."userId"
   WHERE s."gymId" = p_gym AND s.role = 'OWNER' AND s.status = 'ACTIVE'
     AND EXISTS (SELECT 1 FROM "OnlinePaymentSettings" o WHERE o."gymId" = p_gym)
   ORDER BY s."createdAt", s.id
   LIMIT 1
$$;
REVOKE ALL ON FUNCTION app_online_pay_owner(text) FROM PUBLIC;

-- CreateEnum
CREATE TYPE "DevicePunchOutcome" AS ENUM ('CHECKED_IN', 'DENIED', 'DUPLICATE', 'UNLINKED', 'STAFF', 'FUTURE', 'BEFORE_SETUP');

-- CreateEnum
CREATE TYPE "DeviceCommandKind" AS ENUM ('QUERY_USERS', 'REMOVE_USER', 'RESTORE_USER');

-- CreateEnum
CREATE TYPE "DeviceCommandStatus" AS ENUM ('QUEUED', 'SENT', 'DONE', 'FAILED');

-- CreateEnum
CREATE TYPE "DeviceUserAccess" AS ENUM ('ACTIVE', 'REMOVING', 'REMOVED', 'RESTORING');

-- AlterEnum
ALTER TYPE "CheckInMethod" ADD VALUE 'BIOMETRIC';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'DEVICE_OFFLINE';
ALTER TYPE "NotificationType" ADD VALUE 'DEVICE_REVIEW';

-- AlterTable
ALTER TABLE "PlatformPlan" ADD COLUMN     "featureBiometricDevices" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "AccessDevice" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "serialNumber" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "allowedIp" TEXT,
    "removeExpired" BOOLEAN NOT NULL DEFAULT true,
    "removeGraceDays" INTEGER NOT NULL DEFAULT 0,
    "removalHeldAt" TIMESTAMPTZ(3),
    "removalHeldCount" INTEGER,
    "removalApprovedAt" TIMESTAMPTZ(3),
    "firmware" TEXT,
    "userCount" INTEGER,
    "lastSeenAt" TIMESTAMPTZ(3),
    "lastIp" TEXT,
    "lastPunchAt" TIMESTAMPTZ(3),
    "clockSkewSeconds" INTEGER,
    "attlogStamp" TEXT NOT NULL DEFAULT '0',
    "operlogStamp" TEXT NOT NULL DEFAULT '0',
    "usersQueriedAt" TIMESTAMPTZ(3),
    "accessSyncedAt" TIMESTAMPTZ(3),
    "nextCommandSeq" INTEGER NOT NULL DEFAULT 1,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AccessDevice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeviceUser" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "pin" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "access" "DeviceUserAccess" NOT NULL DEFAULT 'ACTIVE',
    "needsEnroll" BOOLEAN NOT NULL DEFAULT false,
    "removedAt" TIMESTAMPTZ(3),
    "syncFailedAt" TIMESTAMPTZ(3),
    "lastPunchAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "DeviceUser_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BiometricLink" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "pin" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "BiometricLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DevicePunch" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "pin" TEXT NOT NULL,
    "punchedAt" TIMESTAMPTZ(3) NOT NULL,
    "verifyType" INTEGER,
    "outcome" "DevicePunchOutcome" NOT NULL,
    "memberId" TEXT,
    "checkInId" TEXT,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "DevicePunch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeviceCommand" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "kind" "DeviceCommandKind" NOT NULL,
    "pin" TEXT,
    "name" TEXT,
    "status" "DeviceCommandStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "returnCode" INTEGER,
    "sentAt" TIMESTAMPTZ(3),
    "doneAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "DeviceCommand_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AccessDevice_serialNumber_key" ON "AccessDevice"("serialNumber");

-- CreateIndex
CREATE INDEX "AccessDevice_gymId_idx" ON "AccessDevice"("gymId");

-- CreateIndex
CREATE UNIQUE INDEX "AccessDevice_gymId_id_key" ON "AccessDevice"("gymId", "id");

-- CreateIndex
CREATE INDEX "DeviceUser_gymId_pin_idx" ON "DeviceUser"("gymId", "pin");

-- CreateIndex
CREATE UNIQUE INDEX "DeviceUser_deviceId_pin_key" ON "DeviceUser"("deviceId", "pin");

-- CreateIndex
CREATE UNIQUE INDEX "BiometricLink_gymId_pin_key" ON "BiometricLink"("gymId", "pin");

-- CreateIndex
CREATE UNIQUE INDEX "BiometricLink_gymId_memberId_key" ON "BiometricLink"("gymId", "memberId");

-- CreateIndex
CREATE UNIQUE INDEX "DevicePunch_checkInId_key" ON "DevicePunch"("checkInId");

-- CreateIndex
CREATE INDEX "DevicePunch_gymId_outcome_pin_idx" ON "DevicePunch"("gymId", "outcome", "pin");

-- CreateIndex
CREATE INDEX "DevicePunch_gymId_punchedAt_idx" ON "DevicePunch"("gymId", "punchedAt");

-- CreateIndex
CREATE UNIQUE INDEX "DevicePunch_deviceId_pin_punchedAt_key" ON "DevicePunch"("deviceId", "pin", "punchedAt");

-- CreateIndex
CREATE INDEX "DeviceCommand_deviceId_status_idx" ON "DeviceCommand"("deviceId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "DeviceCommand_deviceId_seq_key" ON "DeviceCommand"("deviceId", "seq");

-- AddForeignKey
ALTER TABLE "AccessDevice" ADD CONSTRAINT "AccessDevice_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccessDevice" ADD CONSTRAINT "AccessDevice_gymId_locationId_fkey" FOREIGN KEY ("gymId", "locationId") REFERENCES "Location"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceUser" ADD CONSTRAINT "DeviceUser_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceUser" ADD CONSTRAINT "DeviceUser_gymId_deviceId_fkey" FOREIGN KEY ("gymId", "deviceId") REFERENCES "AccessDevice"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BiometricLink" ADD CONSTRAINT "BiometricLink_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BiometricLink" ADD CONSTRAINT "BiometricLink_gymId_memberId_fkey" FOREIGN KEY ("gymId", "memberId") REFERENCES "Member"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BiometricLink" ADD CONSTRAINT "BiometricLink_gymId_createdById_fkey" FOREIGN KEY ("gymId", "createdById") REFERENCES "StaffMember"("gymId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DevicePunch" ADD CONSTRAINT "DevicePunch_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DevicePunch" ADD CONSTRAINT "DevicePunch_gymId_deviceId_fkey" FOREIGN KEY ("gymId", "deviceId") REFERENCES "AccessDevice"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DevicePunch" ADD CONSTRAINT "DevicePunch_gymId_memberId_fkey" FOREIGN KEY ("gymId", "memberId") REFERENCES "Member"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DevicePunch" ADD CONSTRAINT "DevicePunch_checkInId_fkey" FOREIGN KEY ("checkInId") REFERENCES "CheckIn"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceCommand" ADD CONSTRAINT "DeviceCommand_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceCommand" ADD CONSTRAINT "DeviceCommand_gymId_deviceId_fkey" FOREIGN KEY ("gymId", "deviceId") REFERENCES "AccessDevice"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ═══════════════════ Biometric devices: checks, row-level security, the device's own context ═══════════════════
-- See docs/BIOMETRIC_ATTENDANCE.md. The /iclock routes have no signed-in user: they find the device
-- by serial number (app_device_lookup) and then act as that device (app.device_id), which may only
-- read what a punch needs and write its own device's rows.

ALTER TABLE "AccessDevice" ADD CONSTRAINT "AccessDevice_values" CHECK (
  "serialNumber" ~ '^[A-Z0-9]{6,24}$' AND length(name) BETWEEN 1 AND 60
  AND "removeGraceDays" BETWEEN 0 AND 30 AND "nextCommandSeq" > 0);
ALTER TABLE "DeviceUser" ADD CONSTRAINT "DeviceUser_pin" CHECK (pin ~ '^(0|[1-9][0-9]{0,8})$');
ALTER TABLE "BiometricLink" ADD CONSTRAINT "BiometricLink_pin" CHECK (pin ~ '^[1-9][0-9]{0,8}$');
ALTER TABLE "DevicePunch" ADD CONSTRAINT "DevicePunch_pin" CHECK (pin ~ '^(0|[1-9][0-9]{0,8})$');
ALTER TABLE "DeviceCommand" ADD CONSTRAINT "DeviceCommand_values" CHECK (
  seq > 0 AND attempts >= 0 AND (pin IS NULL OR pin ~ '^(0|[1-9][0-9]{0,8})$')
  AND (kind = 'QUERY_USERS' OR pin IS NOT NULL));

CREATE FUNCTION app_current_device_id() RETURNS text
LANGUAGE sql STABLE SET search_path = "gym-admin-portal", pg_temp AS $$
  SELECT NULLIF(current_setting('app.device_id', true), '')
$$;

-- Acting for an active, registered device of the current gym (the device calls).
CREATE FUNCTION app_is_current_device() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
  SELECT app_current_gym_id() IS NOT NULL AND app_current_device_id() IS NOT NULL
     AND EXISTS (SELECT 1 FROM "AccessDevice" d
                 WHERE d.id = app_current_device_id() AND d."gymId" = app_current_gym_id() AND d."isActive")
$$;

-- Which device a serial number is, and whether its gym may use devices right now. Only what the
-- device's calls need; the app decides with computeSubscriptionAccess() like for signed-in staff.
CREATE FUNCTION app_device_lookup(p_serial text)
RETURNS TABLE (device_id text, gym_id text, location_id text, allowed_ip text, active boolean, timezone text,
               gym_status text, sub_status text, trial_ends_at timestamptz, period_end timestamptz, feature boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
  SELECT d.id, d."gymId", d."locationId", d."allowedIp", d."isActive" AND l."isActive", g.timezone,
         g.status::text, s.status::text, s."trialEndsAt", s."currentPeriodEnd", COALESCE(p."featureBiometricDevices", false)
    FROM "AccessDevice" d
    JOIN "Gym" g ON g.id = d."gymId"
    JOIN "Location" l ON l.id = d."locationId"
    LEFT JOIN "GymSubscription" s ON s."gymId" = g.id
    LEFT JOIN "PlatformPlan" p ON p.id = s."planId"
   WHERE d."serialNumber" = p_serial
$$;
REVOKE ALL ON FUNCTION app_device_lookup(text) FROM PUBLIC;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['AccessDevice', 'DeviceUser', 'BiometricLink', 'DevicePunch', 'DeviceCommand'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_read ON %I FOR SELECT USING ("gymId" = app_current_gym_id() AND (SELECT app_can_access_current_gym()))', t);
    EXECUTE format('CREATE POLICY tenant_insert ON %I FOR INSERT WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()))', t);
    EXECUTE format('CREATE POLICY tenant_update ON %I FOR UPDATE USING ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym())) WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()))', t);
    EXECUTE format('CREATE POLICY tenant_delete ON %I FOR DELETE USING ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()))', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION forbid_gym_change()', t || '_gym_immutable', t);
  END LOOP;

  -- A device's own rows: its users, punches and commands.
  FOREACH t IN ARRAY ARRAY['DeviceUser', 'DevicePunch', 'DeviceCommand'] LOOP
    EXECUTE format('CREATE POLICY device_own ON %I FOR ALL
      USING ("gymId" = app_current_gym_id() AND "deviceId" = app_current_device_id() AND (SELECT app_is_current_device()))
      WITH CHECK ("gymId" = app_current_gym_id() AND "deviceId" = app_current_device_id() AND (SELECT app_is_current_device()))', t);
  END LOOP;

  -- What a punch needs to read: who the PIN is, and their memberships.
  FOREACH t IN ARRAY ARRAY['BiometricLink', 'Member', 'Membership', 'MembershipFreeze', 'CheckIn'] LOOP
    EXECUTE format('CREATE POLICY device_read ON %I FOR SELECT USING ("gymId" = app_current_gym_id() AND (SELECT app_is_current_device()))', t);
  END LOOP;
END $$;

CREATE POLICY device_self_read ON "AccessDevice" FOR SELECT
  USING (id = app_current_device_id() AND "gymId" = app_current_gym_id() AND (SELECT app_is_current_device()));
CREATE POLICY device_self_update ON "AccessDevice" FOR UPDATE
  USING (id = app_current_device_id() AND "gymId" = app_current_gym_id() AND (SELECT app_is_current_device()))
  WITH CHECK (id = app_current_device_id() AND "gymId" = app_current_gym_id());

-- A device records biometric check-ins at its own location, never on behalf of a staff member.
-- (Compared as text: the enum value is new in this migration.)
CREATE POLICY device_insert ON "CheckIn" FOR INSERT WITH CHECK (
  "gymId" = app_current_gym_id() AND (SELECT app_is_current_device())
  AND "method"::text = 'BIOMETRIC' AND "recordedById" IS NULL
  AND "locationId" = (SELECT d."locationId" FROM "AccessDevice" d WHERE d.id = app_current_device_id()));

-- GymPilot Studio (docs/superpowers/specs/2026-12-23-studio-design.md): catalogue, switch, plays, flags.
-- AlterTable
ALTER TABLE "MembershipPlan" ADD COLUMN     "includesStudio" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "PlatformPlan" ADD COLUMN     "featureStudio" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "StudioClip" (
    "id" TEXT NOT NULL,
    "set" "StudioSet" NOT NULL,
    "group" "StudioGroup" NOT NULL,
    "name" TEXT NOT NULL,
    "isFree" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "videoKey" TEXT NOT NULL,
    "thumbKey" TEXT NOT NULL,
    "isHidden" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "StudioClip_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GymStudioSettings" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "updatedById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "GymStudioSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudioPlay" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "clipId" TEXT NOT NULL,
    "playedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudioPlay_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StudioClip_set_group_position_idx" ON "StudioClip"("set", "group", "position");

-- CreateIndex
CREATE UNIQUE INDEX "StudioClip_set_group_name_key" ON "StudioClip"("set", "group", "name");

-- CreateIndex
CREATE UNIQUE INDEX "GymStudioSettings_gymId_key" ON "GymStudioSettings"("gymId");

-- CreateIndex
CREATE INDEX "StudioPlay_gymId_playedAt_idx" ON "StudioPlay"("gymId", "playedAt");

-- CreateIndex
CREATE INDEX "StudioPlay_gymId_memberId_idx" ON "StudioPlay"("gymId", "memberId");

-- AddForeignKey
ALTER TABLE "GymStudioSettings" ADD CONSTRAINT "GymStudioSettings_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudioPlay" ADD CONSTRAINT "StudioPlay_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudioPlay" ADD CONSTRAINT "StudioPlay_gymId_memberId_fkey" FOREIGN KEY ("gymId", "memberId") REFERENCES "Member"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudioPlay" ADD CONSTRAINT "StudioPlay_clipId_fkey" FOREIGN KEY ("clipId") REFERENCES "StudioClip"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ═══════════════════════════ Studio: data access ═══════════════════════════

-- The catalogue is shared by every gym: anyone may read it; only the owner role (import script) writes.
ALTER TABLE "StudioClip" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "StudioClip" FORCE ROW LEVEL SECURITY;
CREATE POLICY studio_clip_read ON "StudioClip" FOR SELECT USING (true);

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['GymStudioSettings', 'StudioPlay'] LOOP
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

-- Members see whether their gym has Studio on, and record their own plays (member action only).
CREATE POLICY member_read ON "GymStudioSettings" FOR SELECT
  USING ("gymId" = app_current_gym_id() AND (SELECT app_current_member_id()) IS NOT NULL);
CREATE POLICY member_action_insert ON "StudioPlay" FOR INSERT
  WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_member_action()) AND "memberId" = (SELECT app_current_member_id()));

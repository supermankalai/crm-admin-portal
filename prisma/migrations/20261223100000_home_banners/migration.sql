-- CreateEnum
CREATE TYPE "BannerKind" AS ENUM ('DESIGNED', 'IMAGE');

-- CreateEnum
CREATE TYPE "BannerTheme" AS ENUM ('BRAND', 'DARK', 'SUNNY');

-- CreateEnum
CREATE TYPE "BannerAction" AS ENUM ('NONE', 'PRODUCT', 'SHOP', 'CLASSES', 'ANNOUNCEMENT');

-- AlterEnum
ALTER TYPE "FileKind" ADD VALUE 'HOME_BANNER';

-- CreateTable
CREATE TABLE "HomeBanner" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "kind" "BannerKind" NOT NULL,
    "theme" "BannerTheme",
    "label" TEXT,
    "title" TEXT,
    "subtitle" TEXT,
    "altText" TEXT,
    "imageFileId" TEXT,
    "action" "BannerAction" NOT NULL DEFAULT 'NONE',
    "productId" TEXT,
    "announcementId" TEXT,
    "buttonText" TEXT,
    "startsOn" DATE,
    "endsOn" DATE,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "deletedAt" TIMESTAMPTZ(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "HomeBanner_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "HomeBanner_gymId_sortOrder_idx" ON "HomeBanner"("gymId", "sortOrder");

-- AddForeignKey
ALTER TABLE "HomeBanner" ADD CONSTRAINT "HomeBanner_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HomeBanner" ADD CONSTRAINT "HomeBanner_gymId_imageFileId_fkey" FOREIGN KEY ("gymId", "imageFileId") REFERENCES "FileAsset"("gymId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "HomeBanner" ADD CONSTRAINT "HomeBanner_gymId_productId_fkey" FOREIGN KEY ("gymId", "productId") REFERENCES "ShopProduct"("gymId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "HomeBanner" ADD CONSTRAINT "HomeBanner_gymId_createdById_fkey" FOREIGN KEY ("gymId", "createdById") REFERENCES "StaffMember"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Content rules (the app validates first; these keep the data honest).
ALTER TABLE "HomeBanner" ADD CONSTRAINT "HomeBanner_designed_check"
  CHECK (kind <> 'DESIGNED' OR (title IS NOT NULL AND char_length(title) BETWEEN 2 AND 60 AND theme IS NOT NULL));
ALTER TABLE "HomeBanner" ADD CONSTRAINT "HomeBanner_image_check"
  CHECK (kind <> 'IMAGE' OR ("altText" IS NOT NULL AND char_length("altText") BETWEEN 2 AND 120));
ALTER TABLE "HomeBanner" ADD CONSTRAINT "HomeBanner_lengths_check"
  CHECK ((label IS NULL OR char_length(label) <= 24) AND (subtitle IS NULL OR char_length(subtitle) <= 90) AND ("buttonText" IS NULL OR char_length("buttonText") <= 20));
ALTER TABLE "HomeBanner" ADD CONSTRAINT "HomeBanner_target_check"
  CHECK ((action <> 'PRODUCT' OR "productId" IS NOT NULL) AND (action <> 'ANNOUNCEMENT' OR "announcementId" IS NOT NULL));
ALTER TABLE "HomeBanner" ADD CONSTRAINT "HomeBanner_dates_check"
  CHECK ("startsOn" IS NULL OR "endsOn" IS NULL OR "endsOn" >= "startsOn");

-- Row-level security: staff of the gym, like every tenant table (permissions are checked in the app).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['HomeBanner'] LOOP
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

-- Members read their gym's switched-on banners (dates and targets are checked in the app).
CREATE POLICY member_read_banner ON "HomeBanner" FOR SELECT
  USING ("gymId" = app_current_gym_id() AND (SELECT app_current_member_id()) IS NOT NULL AND "deletedAt" IS NULL AND "isActive");

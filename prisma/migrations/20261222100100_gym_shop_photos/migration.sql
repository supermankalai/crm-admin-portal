-- Members may read product photo file records of their own gym (separate migration: it needs the
-- PRODUCT_PHOTO enum value committed). The bytes are served only through short-lived signed URLs.
CREATE POLICY member_read_product_photo ON "FileAsset" FOR SELECT
  USING ("gymId" = app_current_gym_id() AND kind = 'PRODUCT_PHOTO' AND (SELECT app_current_member_id()) IS NOT NULL);

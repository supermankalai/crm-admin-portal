-- Members may read home banner image records of their own gym (separate migration: it needs the
-- HOME_BANNER enum value committed). The bytes are served only through short-lived signed URLs.
CREATE POLICY member_read_banner_image ON "FileAsset" FOR SELECT
  USING ("gymId" = app_current_gym_id() AND kind = 'HOME_BANNER' AND (SELECT app_current_member_id()) IS NOT NULL);

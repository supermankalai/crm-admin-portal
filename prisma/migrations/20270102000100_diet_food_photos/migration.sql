-- Members may see food photos (their meals show them). A separate migration: a new enum value
-- can't be used in the transaction that adds it.
CREATE POLICY member_read_food_photo ON "FileAsset" FOR SELECT
  USING ("gymId" = app_current_gym_id() AND kind = 'FOOD_PHOTO' AND (SELECT app_current_member_id()) IS NOT NULL);

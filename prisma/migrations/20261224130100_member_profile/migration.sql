-- Members set their own profile photo and gender in the app (docs/superpowers/specs/2026-12-24-home-refresh-design.md).
-- Members can't write the Member or FileAsset tables directly; these definer functions only ever
-- touch the current member's own row, and only inside a member action.

-- Store a new profile photo (already processed and saved by the app server) and point the member
-- at it. The old photo row is removed; its storage key is returned so the server deletes the file.
CREATE FUNCTION member_set_own_photo(p_storage_key text, p_mime text, p_size integer, p_sha text)
RETURNS TABLE (file_id text, old_storage_key text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
DECLARE
  v_member text := app_current_member_id();
  v_gym text := app_current_gym_id();
  v_old_id text;
  v_old_key text;
  v_new_id text := gen_random_uuid()::text;
  v_now timestamptz := now();
BEGIN
  IF v_member IS NULL OR NOT (SELECT app_is_member_action()) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  SELECT m."photoFileId" INTO v_old_id FROM "Member" m WHERE m.id = v_member AND m."gymId" = v_gym AND m."deletedAt" IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501'; END IF;
  INSERT INTO "FileAsset" (id, "gymId", kind, "storageKey", "mimeType", "sizeBytes", sha256, "uploadedById", "createdAt", "updatedAt")
  VALUES (v_new_id, v_gym, 'MEMBER_PHOTO', p_storage_key, p_mime, p_size, p_sha, NULL, v_now, v_now);
  UPDATE "Member" SET "photoFileId" = v_new_id, "updatedAt" = v_now WHERE id = v_member;
  IF v_old_id IS NOT NULL THEN
    DELETE FROM "FileAsset" WHERE id = v_old_id AND "gymId" = v_gym AND kind = 'MEMBER_PHOTO' RETURNING "storageKey" INTO v_old_key;
  END IF;
  RETURN QUERY SELECT v_new_id, v_old_key;
END $$;
REVOKE ALL ON FUNCTION member_set_own_photo(text, text, integer, text) FROM PUBLIC;

-- Set or clear the member's own gender (only picks the app's default avatar).
CREATE FUNCTION member_set_own_gender(p_gender text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
DECLARE v_member text := app_current_member_id();
BEGIN
  IF v_member IS NULL OR NOT (SELECT app_is_member_action()) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  UPDATE "Member" SET gender = p_gender::"Gender", "updatedAt" = now()
   WHERE id = v_member AND "gymId" = app_current_gym_id() AND "deletedAt" IS NULL;
END $$;
REVOKE ALL ON FUNCTION member_set_own_gender(text) FROM PUBLIC;

-- A member reads their own profile photo file (the signed /files/ route re-checks this).
CREATE POLICY member_read_own_photo ON "FileAsset" FOR SELECT
  USING ("gymId" = app_current_gym_id() AND kind = 'MEMBER_PHOTO'
         AND id = (SELECT m."photoFileId" FROM "Member" m WHERE m.id = (SELECT app_current_member_id())));

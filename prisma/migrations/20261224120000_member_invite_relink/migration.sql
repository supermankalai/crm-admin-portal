-- A member the gym deleted and then added again with the same email or phone could not link their
-- existing login: the old member's app link still held the login's one slot in that gym, so the
-- invite failed with "already connected to this gym". The link now moves to the new member.
-- CREATE OR REPLACE keeps the function's owner and grants.
CREATE OR REPLACE FUNCTION member_invite_redeem(p_token_hash text, p_existing_user_id text, p_new_user_id text, p_name text,
                                     p_phone_enc text, p_password_hash text)
RETURNS TABLE (user_id text, gym_id text, gym_slug text, member_id text, created_user boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
DECLARE
  v_inv "MemberAppInvite"%ROWTYPE;
  v_member "Member"%ROWTYPE;
  v_user_id text;
  v_created boolean := false;
  v_now timestamptz := now();
  v_slug text;
  v_link "MemberAccount"%ROWTYPE;
  v_link_member_deleted boolean;
BEGIN
  SELECT * INTO v_inv FROM "MemberAppInvite" WHERE "tokenHash" = p_token_hash FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'member_invite:not_found' USING ERRCODE = 'P0001'; END IF;
  IF v_inv."revokedAt" IS NOT NULL THEN RAISE EXCEPTION 'member_invite:revoked' USING ERRCODE = 'P0001'; END IF;
  IF v_inv."usedAt" IS NOT NULL THEN RAISE EXCEPTION 'member_invite:used' USING ERRCODE = 'P0001'; END IF;
  IF v_inv."expiresAt" <= v_now THEN RAISE EXCEPTION 'member_invite:expired' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO v_member FROM "Member" WHERE id = v_inv."memberId" FOR UPDATE;
  IF v_member."deletedAt" IS NOT NULL THEN RAISE EXCEPTION 'member_invite:revoked' USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM "MemberAccount" WHERE "memberId" = v_member.id) THEN
    RAISE EXCEPTION 'member_invite:already_linked' USING ERRCODE = 'P0001';
  END IF;

  IF p_existing_user_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM "User" u WHERE u.id = p_existing_user_id
                     AND ((v_inv.email IS NOT NULL AND u.email = v_inv.email)
                       OR (v_inv."phoneBlindIndex" IS NOT NULL AND u."phoneBlindIndex" = v_inv."phoneBlindIndex"))) THEN
      RAISE EXCEPTION 'member_invite:identity_mismatch' USING ERRCODE = 'P0001';
    END IF;
    v_user_id := p_existing_user_id;
  ELSE
    IF EXISTS (SELECT 1 FROM "User" u WHERE (v_inv.email IS NOT NULL AND u.email = v_inv.email)
                                        OR (v_inv."phoneBlindIndex" IS NOT NULL AND u."phoneBlindIndex" = v_inv."phoneBlindIndex")) THEN
      RAISE EXCEPTION 'member_invite:account_exists' USING ERRCODE = 'P0001';
    END IF;
    IF p_new_user_id IS NULL OR coalesce(length(btrim(p_name)), 0) < 2
       OR p_password_hash IS NULL OR p_password_hash NOT LIKE '$argon2id$%'
       OR (v_inv."phoneBlindIndex" IS NULL) <> (p_phone_enc IS NULL) THEN
      RAISE EXCEPTION 'member_invite:missing_account_details' USING ERRCODE = 'P0001';
    END IF;
    INSERT INTO "User" (id, email, "phoneEnc", "phoneBlindIndex", name, "passwordHash", "createdAt", "updatedAt")
    VALUES (p_new_user_id, v_inv.email, p_phone_enc, v_inv."phoneBlindIndex", left(btrim(p_name), 80), p_password_hash, v_now, v_now);
    v_user_id := p_new_user_id;
    v_created := true;
  END IF;

  -- One login links to one member per gym. A link left behind by a member the gym deleted moves to
  -- this member (the gym added the same person again); a link to a member still on the books is
  -- refused as before.
  SELECT a.* INTO v_link FROM "MemberAccount" a WHERE a."gymId" = v_inv."gymId" AND a."userId" = v_user_id FOR UPDATE;
  IF FOUND THEN
    SELECT m."deletedAt" IS NOT NULL INTO v_link_member_deleted FROM "Member" m WHERE m.id = v_link."memberId";
    IF NOT coalesce(v_link_member_deleted, false) THEN
      RAISE EXCEPTION 'member_invite:already_member' USING ERRCODE = 'P0001';
    END IF;
    UPDATE "MemberAccount" SET "memberId" = v_member.id, status = 'ACTIVE', "updatedAt" = v_now WHERE id = v_link.id;
  ELSE
    INSERT INTO "MemberAccount" (id, "gymId", "memberId", "userId", status, "createdAt", "updatedAt")
    VALUES (gen_random_uuid()::text, v_inv."gymId", v_member.id, v_user_id, 'ACTIVE', v_now, v_now);
  END IF;
  UPDATE "MemberAppInvite" SET "usedAt" = v_now, "updatedAt" = v_now WHERE id = v_inv.id;
  UPDATE "MemberAppInvite" SET "revokedAt" = v_now, "updatedAt" = v_now
   WHERE "memberId" = v_member.id AND id <> v_inv.id AND "usedAt" IS NULL AND "revokedAt" IS NULL;
  INSERT INTO "AuditLog" (id, "gymId", "actorUserId", "actorType", action, "entityType", "entityId", changes, "createdAt", "updatedAt")
  VALUES (gen_random_uuid()::text, v_inv."gymId", v_user_id, 'USER', 'member.app_invite_accepted', 'Member', v_member.id,
          jsonb_build_object('channel', v_inv.channel::text, 'inviteId', v_inv.id, 'newAccount', v_created,
                             'relinkedFromMemberId', v_link."memberId"), v_now, v_now);

  SELECT slug INTO v_slug FROM "Gym" WHERE id = v_inv."gymId";
  RETURN QUERY SELECT v_user_id, v_inv."gymId", v_slug, v_member.id, v_created;
END $$;

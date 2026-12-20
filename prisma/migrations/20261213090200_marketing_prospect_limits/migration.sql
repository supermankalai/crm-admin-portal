-- Member limits ignore trial visitors (Member.prospect), and are checked again when a trial visitor
-- buys a plan. Same function as 20261002041823_platform_admin otherwise.
CREATE OR REPLACE FUNCTION enforce_plan_limits() RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
DECLARE
  v_limit integer;
  v_count integer;
  v_kind text;
BEGIN
  -- Only rows that start counting toward a limit are checked.
  IF TG_TABLE_NAME = 'Member' THEN
    -- Trial visitors (prospect) don't count; a member starts counting when added, restored, or when
    -- a trial visitor buys a plan (prospect true -> false). See docs/MARKETING.md.
    IF NEW."deletedAt" IS NOT NULL OR NEW.prospect THEN RETURN NEW; END IF;
    IF TG_OP = 'UPDATE' AND OLD."deletedAt" IS NULL AND NOT OLD.prospect THEN RETURN NEW; END IF;
    v_kind := 'members';
  ELSIF TG_TABLE_NAME = 'StaffMember' THEN
    IF NEW.status <> 'ACTIVE' OR (TG_OP = 'UPDATE' AND OLD.status = 'ACTIVE') THEN RETURN NEW; END IF;
    v_kind := 'staff';
  ELSIF TG_TABLE_NAME = 'Location' THEN
    IF NOT NEW."isActive" OR (TG_OP = 'UPDATE' AND OLD."isActive") THEN RETURN NEW; END IF;
    v_kind := 'locations';
  ELSE
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('plan_limit:' || NEW."gymId" || ':' || v_kind));

  SELECT CASE v_kind WHEN 'members' THEN p."maxMembers" WHEN 'staff' THEN p."maxStaff" ELSE p."maxLocations" END
    INTO v_limit
    FROM "GymSubscription" s JOIN "PlatformPlan" p ON p.id = s."planId"
   WHERE s."gymId" = NEW."gymId";
  IF v_limit IS NULL THEN
    RETURN NEW; -- no subscription yet (inside sign-up, before the trial row exists)
  END IF;

  IF v_kind = 'members' THEN
    SELECT count(*) INTO v_count FROM "Member" WHERE "gymId" = NEW."gymId" AND "deletedAt" IS NULL AND NOT prospect AND id <> NEW.id;
  ELSIF v_kind = 'staff' THEN
    SELECT count(*) INTO v_count FROM "StaffMember" WHERE "gymId" = NEW."gymId" AND status = 'ACTIVE' AND id <> NEW.id;
  ELSE
    SELECT count(*) INTO v_count FROM "Location" WHERE "gymId" = NEW."gymId" AND "isActive" AND id <> NEW.id;
  END IF;

  IF v_count >= v_limit THEN
    RAISE EXCEPTION 'plan_limit:%', v_kind USING ERRCODE = 'P0001', DETAIL = format('limit=%s', v_limit);
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER "Member_plan_limit" ON "Member";
CREATE TRIGGER "Member_plan_limit" BEFORE INSERT OR UPDATE OF "deletedAt", prospect ON "Member"
  FOR EACH ROW EXECUTE FUNCTION enforce_plan_limits();

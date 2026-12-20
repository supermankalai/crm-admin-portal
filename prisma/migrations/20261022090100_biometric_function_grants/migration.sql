-- app_is_current_device() is a SECURITY DEFINER helper: like the others, the app role may call it
-- (002_grants.sql) but PUBLIC may not.
REVOKE ALL ON FUNCTION app_is_current_device() FROM PUBLIC;

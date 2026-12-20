-- WhatsApp connect: is this phone number free for this gym? (RLS hides other gyms' connections.)
-- A live connection elsewhere → false. A DISCONNECTED row elsewhere (no token) is removed so the
-- number can move to the new gym, since phoneNumberId is unique across gyms.
CREATE FUNCTION app_wa_claim_phone(p_phone_number_id text, p_gym_id text)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
BEGIN
  IF p_phone_number_id IS NULL OR p_gym_id IS NULL OR p_gym_id <> current_setting('app.current_gym_id', true) THEN
    RETURN false;
  END IF;
  IF EXISTS (SELECT 1 FROM "WhatsAppConnection" c
              WHERE c."phoneNumberId" = p_phone_number_id AND c."gymId" <> p_gym_id AND c.status <> 'DISCONNECTED') THEN
    RETURN false;
  END IF;
  DELETE FROM "WhatsAppConnection" c
   WHERE c."phoneNumberId" = p_phone_number_id AND c."gymId" <> p_gym_id AND c.status = 'DISCONNECTED';
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION app_wa_claim_phone(text, text) FROM PUBLIC;

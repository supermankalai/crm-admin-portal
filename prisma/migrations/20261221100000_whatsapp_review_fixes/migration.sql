-- WhatsApp review fixes (docs/superpowers/specs/2026-12-20-whatsapp-messages-design.md).

-- 1. Webhook changes: a change that names a phone number goes only to the gym that connected that
--    number. The WhatsApp-account fallback is for changes without a number (templates, account),
--    so a STOP sent to another number in the same account never opts this gym's clients out.
CREATE OR REPLACE FUNCTION app_wa_webhook_store(p_phone_number_id text, p_waba_id text, p_field text, p_payload jsonb)
RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
DECLARE
  v_gym text;
  v_id text;
BEGIN
  IF p_field IS NULL OR p_field !~ '^[a-z_]{1,60}$' THEN
    RETURN NULL;
  END IF;
  IF p_phone_number_id IS NOT NULL THEN
    SELECT c."gymId" INTO v_gym FROM "WhatsAppConnection" c
     WHERE c.status <> 'DISCONNECTED' AND c."phoneNumberId" = p_phone_number_id;
  ELSIF p_waba_id IS NOT NULL THEN
    SELECT c."gymId" INTO v_gym FROM "WhatsAppConnection" c
     WHERE c.status <> 'DISCONNECTED' AND c."wabaId" = p_waba_id
     ORDER BY c."connectedAt" DESC LIMIT 1;
  END IF;
  IF v_gym IS NULL THEN
    RETURN NULL;
  END IF;
  INSERT INTO "WhatsAppWebhookEvent" (id, "gymId", field, payload)
  VALUES (gen_random_uuid()::text, v_gym, p_field, COALESCE(p_payload, '{}'::jsonb))
  RETURNING id INTO v_id;
  RETURN v_id;
END
$$;
REVOKE ALL ON FUNCTION app_wa_webhook_store(text, text, text, jsonb) FROM PUBLIC;

-- 2. Connect: a phone number AND its WhatsApp account belong to one gym. Two gyms on one account
--    would share message wording, webhooks and Meta's bill. Returns 'ok', 'phone_taken' or
--    'waba_taken'. A DISCONNECTED row elsewhere for the number is removed so the number can move.
DROP FUNCTION IF EXISTS app_wa_claim_phone(text, text);
CREATE FUNCTION app_wa_claim(p_phone_number_id text, p_waba_id text, p_gym_id text)
RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
BEGIN
  IF p_phone_number_id IS NULL OR p_waba_id IS NULL OR p_gym_id IS NULL OR p_gym_id <> current_setting('app.current_gym_id', true) THEN
    RETURN 'phone_taken';
  END IF;
  IF EXISTS (SELECT 1 FROM "WhatsAppConnection" c
              WHERE c."phoneNumberId" = p_phone_number_id AND c."gymId" <> p_gym_id AND c.status <> 'DISCONNECTED') THEN
    RETURN 'phone_taken';
  END IF;
  IF EXISTS (SELECT 1 FROM "WhatsAppConnection" c
              WHERE c."wabaId" = p_waba_id AND c."gymId" <> p_gym_id AND c.status <> 'DISCONNECTED') THEN
    RETURN 'waba_taken';
  END IF;
  DELETE FROM "WhatsAppConnection" c
   WHERE c."phoneNumberId" = p_phone_number_id AND c."gymId" <> p_gym_id AND c.status = 'DISCONNECTED';
  RETURN 'ok';
END
$$;
REVOKE ALL ON FUNCTION app_wa_claim(text, text, text) FROM PUBLIC;

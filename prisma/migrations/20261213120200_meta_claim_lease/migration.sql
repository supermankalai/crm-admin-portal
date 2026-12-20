-- A claim now holds a 10-minute lease ("nextTryAt"): if the process handling the event dies, the jobs
-- worker sees the lease run out and puts the event back to FAILED (due), so the lead isn't lost.
CREATE OR REPLACE FUNCTION app_meta_event_claim(p_event_id text)
RETURNS TABLE (gym_id text, connection_id text, page_id text, page_token_enc text, leadgen_id text, via_import boolean,
               timezone text, received_at timestamptz, attempts integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
BEGIN
  RETURN QUERY
  UPDATE "MetaWebhookEvent" e
     SET status = 'PROCESSING', attempts = e.attempts + 1, "nextTryAt" = now() + interval '10 minutes'
    FROM "MetaConnection" c, "Gym" g
    LEFT JOIN "GymSubscription" s ON s."gymId" = g.id
    LEFT JOIN "PlatformPlan" p ON p.id = s."planId"
   WHERE e.id = p_event_id
     AND (e.status = 'PENDING' OR (e.status = 'FAILED' AND e."nextTryAt" IS NOT NULL AND e."nextTryAt" <= now()))
     AND c."gymId" = e."gymId" AND c.status = 'CONNECTED' AND c."pageTokenEnc" IS NOT NULL
     AND g.id = e."gymId" AND g.status::text IN ('ACTIVE', 'TRIAL') AND COALESCE(p."featureMarketing", false)
  RETURNING e."gymId", c.id, c."pageId", c."pageTokenEnc", e."leadgenId", e."viaImport", g.timezone, e."receivedAt", e.attempts - 1;
END
$$;
REVOKE ALL ON FUNCTION app_meta_event_claim(text) FROM PUBLIC;

-- CreateEnum
CREATE TYPE "DemoRequestStatus" AS ENUM ('NEW', 'CONTACTED');

-- CreateTable
CREATE TABLE "DemoRequest" (
    "id" TEXT NOT NULL,
    "contactName" TEXT NOT NULL,
    "gymName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "bestTime" TEXT NOT NULL,
    "message" TEXT,
    "status" "DemoRequestStatus" NOT NULL DEFAULT 'NEW',
    "contactedAt" TIMESTAMPTZ(3),
    "contactedById" TEXT,
    "ip" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "DemoRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DemoRequest_status_createdAt_idx" ON "DemoRequest"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "DemoRequest" ADD CONSTRAINT "DemoRequest_contactedById_fkey" FOREIGN KEY ("contactedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ═══════════════════════════ Demo requests: rules and access ═══════════════════════════

ALTER TABLE "DemoRequest" ADD CONSTRAINT "DemoRequest_values" CHECK (
  email = lower(btrim(email)) AND length(email) BETWEEN 3 AND 254
  AND length(btrim("contactName")) BETWEEN 2 AND 80 AND length(btrim("gymName")) BETWEEN 2 AND 80
  AND length(btrim(phone)) BETWEEN 5 AND 32 AND length(btrim(city)) BETWEEN 2 AND 80
  AND "bestTime" IN ('Morning', 'Afternoon', 'Evening', 'Any time')
  AND (message IS NULL OR length(message) <= 500)
  AND ((status = 'CONTACTED') = ("contactedAt" IS NOT NULL)));

-- Only platform admins read requests and mark them contacted. Visitors create them only through
-- demo_request_create below; nobody deletes them.
ALTER TABLE "DemoRequest" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DemoRequest" FORCE ROW LEVEL SECURITY;
CREATE POLICY platform_admin_read ON "DemoRequest" FOR SELECT USING ((SELECT app_is_platform_admin()));
CREATE POLICY platform_admin_update ON "DemoRequest" FOR UPDATE
  USING ((SELECT app_is_platform_admin())) WITH CHECK ((SELECT app_is_platform_admin()));

-- A visitor books a demo. A second press of the button (same email, still new, within a day) returns
-- the request already made instead of a copy; "created" says which.
CREATE FUNCTION demo_request_create(
  p_contact_name text, p_gym_name text, p_phone text, p_email text, p_city text,
  p_best_time text, p_message text, p_ip text
) RETURNS TABLE (id text, created boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
DECLARE
  v_email text := NULLIF(lower(btrim(p_email)), '');
  v_existing text;
  v_id text := gen_random_uuid()::text;
BEGIN
  IF v_email IS NULL THEN RAISE EXCEPTION 'demo:missing_email' USING ERRCODE = 'P0001'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('demo-email:' || v_email));
  SELECT r.id INTO v_existing FROM "DemoRequest" r
   WHERE r.email = v_email AND r.status = 'NEW' AND r."createdAt" > now() - interval '1 day'
   ORDER BY r."createdAt" DESC LIMIT 1;
  IF v_existing IS NOT NULL THEN
    RETURN QUERY SELECT v_existing, false;
    RETURN;
  END IF;
  INSERT INTO "DemoRequest" (id, "contactName", "gymName", phone, email, city, "bestTime", message, ip,
                             "createdAt", "updatedAt")
  VALUES (v_id, btrim(p_contact_name), btrim(p_gym_name), btrim(p_phone), v_email, btrim(p_city),
          p_best_time, NULLIF(btrim(p_message), ''), p_ip, now(), now());
  RETURN QUERY SELECT v_id, true;
END $$;
REVOKE ALL ON FUNCTION demo_request_create(text, text, text, text, text, text, text, text) FROM PUBLIC;

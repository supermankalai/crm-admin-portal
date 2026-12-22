-- CreateEnum
CREATE TYPE "ShopCategory" AS ENUM ('SUPPLEMENTS', 'APPAREL', 'ACCESSORIES', 'DRINKS_SNACKS', 'OTHER');

-- CreateEnum
CREATE TYPE "ShopOrderStatus" AS ENUM ('PLACED', 'READY', 'COLLECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ShopCancelledBy" AS ENUM ('MEMBER', 'STAFF');

-- AlterEnum
ALTER TYPE "FileKind" ADD VALUE 'PRODUCT_PHOTO';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'SHOP_ORDER_READY';
ALTER TYPE "NotificationType" ADD VALUE 'SHOP_ORDER_CANCELLED';

-- AlterTable
ALTER TABLE "PlatformPlan" ADD COLUMN     "featureShop" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "ShopProduct" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "category" "ShopCategory" NOT NULL,
    "priceMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "options" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "photoId" TEXT,
    "inStock" BOOLEAN NOT NULL DEFAULT true,
    "isVisible" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "deletedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ShopProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShopOrder" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "memberId" TEXT NOT NULL,
    "status" "ShopOrderStatus" NOT NULL DEFAULT 'PLACED',
    "note" TEXT,
    "totalMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "placedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readyAt" TIMESTAMPTZ(3),
    "collectedAt" TIMESTAMPTZ(3),
    "cancelledAt" TIMESTAMPTZ(3),
    "cancelledBy" "ShopCancelledBy",
    "cancelReason" TEXT,
    "invoiceId" TEXT,
    "handledById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ShopOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShopOrderItem" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "productId" TEXT,
    "name" TEXT NOT NULL,
    "option" TEXT,
    "unitPriceMinor" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,
    "lineTotalMinor" INTEGER NOT NULL,

    CONSTRAINT "ShopOrderItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ShopProduct_gymId_deletedAt_isVisible_idx" ON "ShopProduct"("gymId", "deletedAt", "isVisible");

-- CreateIndex
CREATE UNIQUE INDEX "ShopProduct_gymId_id_key" ON "ShopProduct"("gymId", "id");

-- CreateIndex
CREATE INDEX "ShopOrder_gymId_status_placedAt_idx" ON "ShopOrder"("gymId", "status", "placedAt");

-- CreateIndex
CREATE INDEX "ShopOrder_gymId_memberId_placedAt_idx" ON "ShopOrder"("gymId", "memberId", "placedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ShopOrder_gymId_id_key" ON "ShopOrder"("gymId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ShopOrder_gymId_number_key" ON "ShopOrder"("gymId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "ShopOrder_gymId_invoiceId_key" ON "ShopOrder"("gymId", "invoiceId");

-- CreateIndex
CREATE INDEX "ShopOrderItem_gymId_orderId_idx" ON "ShopOrderItem"("gymId", "orderId");

-- AddForeignKey
ALTER TABLE "ShopProduct" ADD CONSTRAINT "ShopProduct_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShopProduct" ADD CONSTRAINT "ShopProduct_gymId_photoId_fkey" FOREIGN KEY ("gymId", "photoId") REFERENCES "FileAsset"("gymId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ShopOrder" ADD CONSTRAINT "ShopOrder_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShopOrder" ADD CONSTRAINT "ShopOrder_gymId_memberId_fkey" FOREIGN KEY ("gymId", "memberId") REFERENCES "Member"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShopOrder" ADD CONSTRAINT "ShopOrder_gymId_invoiceId_fkey" FOREIGN KEY ("gymId", "invoiceId") REFERENCES "Invoice"("gymId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ShopOrder" ADD CONSTRAINT "ShopOrder_gymId_handledById_fkey" FOREIGN KEY ("gymId", "handledById") REFERENCES "StaffMember"("gymId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ShopOrderItem" ADD CONSTRAINT "ShopOrderItem_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShopOrderItem" ADD CONSTRAINT "ShopOrderItem_gymId_orderId_fkey" FOREIGN KEY ("gymId", "orderId") REFERENCES "ShopOrder"("gymId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShopOrderItem" ADD CONSTRAINT "ShopOrderItem_gymId_productId_fkey" FOREIGN KEY ("gymId", "productId") REFERENCES "ShopProduct"("gymId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;


-- ═══════════════════════════════ Gym shop: rules ═══════════════════════════════

ALTER TABLE "ShopProduct"
  ADD CONSTRAINT "ShopProduct_values" CHECK (
    char_length(name) BETWEEN 2 AND 80 AND (description IS NULL OR char_length(description) <= 500)
    AND "priceMinor" BETWEEN 1 AND 10000000 AND coalesce(cardinality(options), 0) <= 10);

ALTER TABLE "ShopOrder"
  ADD CONSTRAINT "ShopOrder_values" CHECK (
    number >= 1001 AND "totalMinor" >= 0
    AND (note IS NULL OR char_length(note) <= 300)
    AND ("cancelReason" IS NULL OR char_length("cancelReason") <= 200)
    AND ((status = 'CANCELLED') = ("cancelledAt" IS NOT NULL AND "cancelledBy" IS NOT NULL))
    AND ((status = 'COLLECTED') = ("collectedAt" IS NOT NULL AND "invoiceId" IS NOT NULL)));

ALTER TABLE "ShopOrderItem"
  ADD CONSTRAINT "ShopOrderItem_values" CHECK (
    quantity BETWEEN 1 AND 20 AND "unitPriceMinor" >= 0 AND "lineTotalMinor" = "unitPriceMinor" * quantity);

-- ═══════════════════════════ Gym shop: data access ═══════════════════════════

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ShopProduct', 'ShopOrder', 'ShopOrderItem'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_read ON %I FOR SELECT USING ("gymId" = app_current_gym_id() AND (SELECT app_can_access_current_gym()))', t);
    EXECUTE format('CREATE POLICY tenant_insert ON %I FOR INSERT WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()))', t);
    EXECUTE format('CREATE POLICY tenant_update ON %I FOR UPDATE
      USING ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()))
      WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()))', t);
    EXECUTE format('CREATE POLICY tenant_delete ON %I FOR DELETE USING ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()))', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION forbid_gym_change()', t || '_gym_immutable', t);
  END LOOP;
END $$;

-- Members see the gym's visible, non-archived products, and only their own orders and lines.
CREATE POLICY member_read_shop ON "ShopProduct" FOR SELECT
  USING ("gymId" = app_current_gym_id() AND (SELECT app_current_member_id()) IS NOT NULL AND "deletedAt" IS NULL AND "isVisible");
CREATE POLICY member_own_read ON "ShopOrder" FOR SELECT
  USING ("gymId" = app_current_gym_id() AND "memberId" = (SELECT app_current_member_id()));
CREATE POLICY member_own_read ON "ShopOrderItem" FOR SELECT
  USING ("gymId" = app_current_gym_id()
    AND EXISTS (SELECT 1 FROM "ShopOrder" o WHERE o.id = "orderId" AND o."memberId" = (SELECT app_current_member_id())));

-- Placing and cancelling an order run as a member action (app.member_action = on, set only by the
-- server's member-action wrapper): a new PLACED order of their own, its lines, and a cancel.
CREATE POLICY member_action_insert ON "ShopOrder" FOR INSERT
  WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_member_action())
    AND "memberId" = (SELECT app_current_member_id()) AND status = 'PLACED' AND "invoiceId" IS NULL AND "handledById" IS NULL);
CREATE POLICY member_action_insert ON "ShopOrderItem" FOR INSERT
  WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_member_action())
    AND EXISTS (SELECT 1 FROM "ShopOrder" o WHERE o.id = "orderId" AND o."memberId" = (SELECT app_current_member_id()) AND o.status = 'PLACED'));
CREATE POLICY member_action_update ON "ShopOrder" FOR UPDATE
  USING ("gymId" = app_current_gym_id() AND (SELECT app_is_member_action()) AND "memberId" = (SELECT app_current_member_id()))
  WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_member_action()) AND "memberId" = (SELECT app_current_member_id()));

-- Outside staff contexts an order can only go from PLACED to CANCELLED by the member, nothing else.
CREATE FUNCTION shop_order_non_staff_update_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = "gym-admin-portal", pg_temp AS $$
BEGIN
  IF app_current_gym_id() IS NULL OR (SELECT app_is_staff_of_current_gym()) THEN
    RETURN NEW; -- owner role (jobs) or real staff
  END IF;
  IF OLD.status <> 'PLACED' OR NEW.status <> 'CANCELLED' OR NEW."cancelledBy" IS DISTINCT FROM 'MEMBER'
     OR (to_jsonb(NEW) - 'status' - 'cancelledAt' - 'cancelledBy' - 'cancelReason' - 'updatedAt')
        IS DISTINCT FROM (to_jsonb(OLD) - 'status' - 'cancelledAt' - 'cancelledBy' - 'cancelReason' - 'updatedAt') THEN
    RAISE EXCEPTION 'a member can only cancel a placed order' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "ShopOrder_non_staff_update_guard" BEFORE UPDATE ON "ShopOrder"
  FOR EACH ROW EXECUTE FUNCTION shop_order_non_staff_update_guard();

-- Per-gym order numbers (1001, 1002, …). Members can't touch GymCounter, so the number comes from
-- this function, callable by the gym's staff or during a member action.
CREATE FUNCTION shop_next_order_number() RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
DECLARE
  v_gym text := app_current_gym_id();
  v_value integer;
BEGIN
  IF v_gym IS NULL OR NOT ((SELECT app_is_member_action()) OR (SELECT app_is_staff_of_current_gym())) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  INSERT INTO "GymCounter" (id, "gymId", key, value, "createdAt", "updatedAt")
  VALUES (gen_random_uuid()::text, v_gym, 'shopOrder', 1, now(), now())
  ON CONFLICT ("gymId", key) DO UPDATE SET value = "GymCounter".value + 1, "updatedAt" = now()
  RETURNING value INTO v_value;
  RETURN 1000 + v_value;
END $$;
REVOKE ALL ON FUNCTION shop_next_order_number() FROM PUBLIC;

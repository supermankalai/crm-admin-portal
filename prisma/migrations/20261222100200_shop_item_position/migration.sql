-- Keep order lines in the order the member placed them.
ALTER TABLE "ShopOrderItem" ADD COLUMN "position" INTEGER NOT NULL DEFAULT 0;

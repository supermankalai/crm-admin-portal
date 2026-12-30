-- Discount limit on membership sales (each plan sets the most front desk and trainers may give).

-- AlterTable
ALTER TABLE "MembershipPlan" ADD COLUMN     "maxDiscountPct" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "discountMinor" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "discountReason" TEXT;

ALTER TABLE "MembershipPlan"
  ADD CONSTRAINT "MembershipPlan_max_discount" CHECK ("maxDiscountPct" BETWEEN 0 AND 100);
-- subtotalMinor is the price after the discount; the discount is kept beside it for the invoice.
ALTER TABLE "Invoice"
  ADD CONSTRAINT "Invoice_discount" CHECK ("discountMinor" >= 0 AND ("discountReason" IS NULL OR length("discountReason") <= 120));

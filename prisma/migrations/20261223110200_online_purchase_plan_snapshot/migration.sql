-- A purchase keeps the plan's length and class credits as they were when the member tapped Pay,
-- like its price: the member gets what they paid for even if the owner edits the plan meanwhile.
ALTER TABLE "OnlinePlanPurchase" ADD COLUMN "durationDays" INTEGER;
ALTER TABLE "OnlinePlanPurchase" ADD COLUMN "classCredits" INTEGER;

UPDATE "OnlinePlanPurchase" p SET "durationDays" = m."durationDays", "classCredits" = m."classCredits"
FROM "MembershipPlan" m WHERE m."gymId" = p."gymId" AND m.id = p."planId";

ALTER TABLE "OnlinePlanPurchase" ALTER COLUMN "durationDays" SET NOT NULL;

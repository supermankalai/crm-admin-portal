-- Leads can now come from Meta lead ads (docs/MARKETING_META.md).
ALTER TABLE "Lead" DROP CONSTRAINT "Lead_values_check";
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_values_check" CHECK (
  length("firstName") BETWEEN 1 AND 60 AND length("lastName") <= 60
  AND ("stage" = 'LOST') = ("lostReason" IS NOT NULL)
  AND ("stage" <> 'JOINED' OR "joinedAt" IS NOT NULL)
  AND "createdVia" IN ('STAFF', 'JOIN_FORM', 'META')
  AND ("joinedAmountMinor" IS NULL OR "joinedAmountMinor" >= 0));

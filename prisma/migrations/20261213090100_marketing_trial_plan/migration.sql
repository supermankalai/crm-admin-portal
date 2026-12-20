-- One built-in free-trial plan per gym (docs/MARKETING.md). Separate from the migration that added
-- the TRIAL value: a new enum value can't be used in the transaction that adds it.
CREATE UNIQUE INDEX "MembershipPlan_one_trial_key" ON "MembershipPlan"("gymId")
  WHERE "type" = 'TRIAL' AND "deletedAt" IS NULL;

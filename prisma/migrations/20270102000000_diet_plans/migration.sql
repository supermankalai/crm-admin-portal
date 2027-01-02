-- Diet plans: a food library per gym, plans of meals for workout and rest days, and member logs.
-- CreateEnum
CREATE TYPE "DietCategory" AS ENUM ('BREAKFAST', 'PROTEIN', 'CARBS', 'FRUITS_NUTS', 'SIDES_DRINKS');

-- CreateEnum
CREATE TYPE "FoodType" AS ENUM ('VEG', 'EGG', 'NON_VEG');

-- CreateEnum
CREATE TYPE "DietGoal" AS ENUM ('FAT_LOSS', 'MUSCLE_GAIN', 'MAINTAIN', 'GENERAL');

-- CreateEnum
CREATE TYPE "DietPlanStatus" AS ENUM ('DRAFT', 'ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "DietDayType" AS ENUM ('WORKOUT', 'REST');

-- CreateEnum
CREATE TYPE "MealLogStatus" AS ENUM ('AS_PLANNED', 'SWAPPED', 'SKIPPED');

-- AlterEnum
ALTER TYPE "FileKind" ADD VALUE 'FOOD_PHOTO';

-- CreateTable
CREATE TABLE "DietFood" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "builtinKey" TEXT,
    "name" TEXT NOT NULL,
    "category" "DietCategory" NOT NULL,
    "foodType" "FoodType" NOT NULL,
    "portion" TEXT NOT NULL,
    "kcal" INTEGER NOT NULL,
    "proteinDg" INTEGER NOT NULL,
    "carbsDg" INTEGER NOT NULL,
    "fatDg" INTEGER NOT NULL,
    "photoId" TEXT,
    "archivedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "DietFood_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DietPlan" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "trainerId" TEXT NOT NULL,
    "memberId" TEXT,
    "title" TEXT NOT NULL,
    "goal" "DietGoal" NOT NULL,
    "foodType" "FoodType" NOT NULL,
    "kcalTarget" INTEGER NOT NULL,
    "proteinTargetG" INTEGER NOT NULL,
    "carbsTargetG" INTEGER NOT NULL,
    "fatTargetG" INTEGER NOT NULL,
    "hasRestDay" BOOLEAN NOT NULL DEFAULT false,
    "restKcalTarget" INTEGER,
    "restCarbsTargetG" INTEGER,
    "waterMl" INTEGER NOT NULL DEFAULT 3000,
    "notesEnc" TEXT,
    "reviewOn" DATE,
    "status" "DietPlanStatus" NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "DietPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DietMeal" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "dayType" "DietDayType" NOT NULL,
    "position" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "atMinute" INTEGER,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "DietMeal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DietMealItem" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "mealId" TEXT NOT NULL,
    "foodId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "qtyTenths" INTEGER NOT NULL,
    "isSwap" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DietMealItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DietMealLog" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "mealId" TEXT NOT NULL,
    "onDate" DATE NOT NULL,
    "status" "MealLogStatus" NOT NULL,
    "swapFoodId" TEXT,
    "photoKey" TEXT,
    "photoMime" TEXT,
    "photoBytes" INTEGER,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "DietMealLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DietDayLog" (
    "id" TEXT NOT NULL,
    "gymId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "onDate" DATE NOT NULL,
    "dayType" "DietDayType" NOT NULL DEFAULT 'WORKOUT',
    "glasses" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "DietDayLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DietFood_gymId_category_idx" ON "DietFood"("gymId", "category");

-- CreateIndex
CREATE UNIQUE INDEX "DietFood_gymId_id_key" ON "DietFood"("gymId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "DietFood_gymId_builtinKey_key" ON "DietFood"("gymId", "builtinKey");

-- CreateIndex
CREATE INDEX "DietPlan_gymId_trainerId_idx" ON "DietPlan"("gymId", "trainerId");

-- CreateIndex
CREATE INDEX "DietPlan_gymId_memberId_status_idx" ON "DietPlan"("gymId", "memberId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "DietPlan_gymId_id_key" ON "DietPlan"("gymId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "DietMeal_gymId_id_key" ON "DietMeal"("gymId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "DietMeal_planId_dayType_position_key" ON "DietMeal"("planId", "dayType", "position");

-- CreateIndex
CREATE INDEX "DietMealItem_gymId_foodId_idx" ON "DietMealItem"("gymId", "foodId");

-- CreateIndex
CREATE UNIQUE INDEX "DietMealItem_mealId_position_key" ON "DietMealItem"("mealId", "position");

-- CreateIndex
CREATE INDEX "DietMealLog_gymId_memberId_onDate_idx" ON "DietMealLog"("gymId", "memberId", "onDate");

-- CreateIndex
CREATE UNIQUE INDEX "DietMealLog_memberId_mealId_onDate_key" ON "DietMealLog"("memberId", "mealId", "onDate");

-- CreateIndex
CREATE INDEX "DietDayLog_gymId_memberId_onDate_idx" ON "DietDayLog"("gymId", "memberId", "onDate");

-- CreateIndex
CREATE UNIQUE INDEX "DietDayLog_memberId_onDate_key" ON "DietDayLog"("memberId", "onDate");

-- AddForeignKey
ALTER TABLE "DietFood" ADD CONSTRAINT "DietFood_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DietFood" ADD CONSTRAINT "DietFood_gymId_photoId_fkey" FOREIGN KEY ("gymId", "photoId") REFERENCES "FileAsset"("gymId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DietPlan" ADD CONSTRAINT "DietPlan_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DietPlan" ADD CONSTRAINT "DietPlan_gymId_trainerId_fkey" FOREIGN KEY ("gymId", "trainerId") REFERENCES "StaffMember"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DietPlan" ADD CONSTRAINT "DietPlan_gymId_memberId_fkey" FOREIGN KEY ("gymId", "memberId") REFERENCES "Member"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DietMeal" ADD CONSTRAINT "DietMeal_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DietMeal" ADD CONSTRAINT "DietMeal_gymId_planId_fkey" FOREIGN KEY ("gymId", "planId") REFERENCES "DietPlan"("gymId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DietMealItem" ADD CONSTRAINT "DietMealItem_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DietMealItem" ADD CONSTRAINT "DietMealItem_gymId_mealId_fkey" FOREIGN KEY ("gymId", "mealId") REFERENCES "DietMeal"("gymId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DietMealItem" ADD CONSTRAINT "DietMealItem_gymId_foodId_fkey" FOREIGN KEY ("gymId", "foodId") REFERENCES "DietFood"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DietMealLog" ADD CONSTRAINT "DietMealLog_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DietMealLog" ADD CONSTRAINT "DietMealLog_gymId_memberId_fkey" FOREIGN KEY ("gymId", "memberId") REFERENCES "Member"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DietMealLog" ADD CONSTRAINT "DietMealLog_gymId_mealId_fkey" FOREIGN KEY ("gymId", "mealId") REFERENCES "DietMeal"("gymId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DietMealLog" ADD CONSTRAINT "DietMealLog_gymId_swapFoodId_fkey" FOREIGN KEY ("gymId", "swapFoodId") REFERENCES "DietFood"("gymId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "DietDayLog" ADD CONSTRAINT "DietDayLog_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DietDayLog" ADD CONSTRAINT "DietDayLog_gymId_memberId_fkey" FOREIGN KEY ("gymId", "memberId") REFERENCES "Member"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ═══════════════════════════ Values ═══════════════════════════

ALTER TABLE "DietFood" ADD CONSTRAINT "DietFood_values" CHECK (
  char_length(name) BETWEEN 1 AND 60 AND char_length(portion) BETWEEN 1 AND 60
  AND kcal BETWEEN 0 AND 3000 AND "proteinDg" BETWEEN 0 AND 3000 AND "carbsDg" BETWEEN 0 AND 3000 AND "fatDg" BETWEEN 0 AND 3000
  AND ("builtinKey" IS NULL OR "builtinKey" ~ '^[a-z]{2,30}$'));

ALTER TABLE "DietPlan" ADD CONSTRAINT "DietPlan_values" CHECK (
  char_length(title) BETWEEN 1 AND 80
  AND "kcalTarget" BETWEEN 800 AND 6000 AND "proteinTargetG" BETWEEN 20 AND 400
  AND "carbsTargetG" BETWEEN 20 AND 900 AND "fatTargetG" BETWEEN 10 AND 300
  AND ("restKcalTarget" IS NULL OR "restKcalTarget" BETWEEN 800 AND 6000)
  AND ("restCarbsTargetG" IS NULL OR "restCarbsTargetG" BETWEEN 20 AND 900)
  AND "waterMl" BETWEEN 500 AND 8000
  AND ("memberId" IS NOT NULL OR "reviewOn" IS NULL));

ALTER TABLE "DietMeal" ADD CONSTRAINT "DietMeal_values" CHECK (
  position BETWEEN 0 AND 9 AND char_length(name) BETWEEN 1 AND 40
  AND ("atMinute" IS NULL OR "atMinute" BETWEEN 0 AND 1439));

ALTER TABLE "DietMealItem" ADD CONSTRAINT "DietMealItem_values" CHECK (position BETWEEN 0 AND 29 AND "qtyTenths" BETWEEN 1 AND 200);

ALTER TABLE "DietMealLog" ADD CONSTRAINT "DietMealLog_values" CHECK (
  ("swapFoodId" IS NULL OR status = 'SWAPPED')
  AND (("photoKey" IS NULL AND "photoMime" IS NULL AND "photoBytes" IS NULL)
    OR ("photoKey" IS NOT NULL AND "photoMime" IS NOT NULL AND "photoBytes" > 0)));

ALTER TABLE "DietDayLog" ADD CONSTRAINT "DietDayLog_values" CHECK (glasses BETWEEN 0 AND 40);

-- A member follows one diet plan at a time.
CREATE UNIQUE INDEX "DietPlan_one_active_per_member" ON "DietPlan"("gymId", "memberId") WHERE status = 'ACTIVE' AND "memberId" IS NOT NULL;

-- ═══════════════════════════ Data access ═══════════════════════════
-- Plans work like workout plans: managers see all; trainers see plans they wrote and their
-- clients' plans; the member sees their own active plan. Front desk sees none of it.

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['DietFood', 'DietPlan', 'DietMeal', 'DietMealItem', 'DietMealLog', 'DietDayLog'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION forbid_gym_change()', t || '_gym_immutable', t);
  END LOOP;
END $$;

-- The food library: any staff reads it (writes are checked in the app: workouts.manage);
-- members read it to show their meals. Foods are archived, never deleted.
CREATE POLICY tenant_read ON "DietFood" FOR SELECT USING ("gymId" = app_current_gym_id() AND (SELECT app_can_access_current_gym()));
CREATE POLICY member_read ON "DietFood" FOR SELECT USING ("gymId" = app_current_gym_id() AND (SELECT app_current_member_id()) IS NOT NULL);
CREATE POLICY staff_insert ON "DietFood" FOR INSERT WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()));
CREATE POLICY staff_update ON "DietFood" FOR UPDATE
  USING ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()))
  WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym()));

CREATE POLICY staff_read ON "DietPlan" FOR SELECT USING (
  "gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym())
  AND ((SELECT app_is_manager_of_current_gym()) OR "trainerId" = (SELECT app_current_staff_id())
       OR ("memberId" IS NOT NULL AND app_is_trainer_of("memberId"))));
CREATE POLICY staff_insert ON "DietPlan" FOR INSERT WITH CHECK (
  "gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym())
  AND ((SELECT app_is_manager_of_current_gym())
       OR ("trainerId" = (SELECT app_current_staff_id()) AND ("memberId" IS NULL OR app_is_trainer_of("memberId")))));
-- Besides the author (or a manager), a member's trainer may archive the plan it replaces.
CREATE POLICY staff_update ON "DietPlan" FOR UPDATE
  USING ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym())
         AND ((SELECT app_is_manager_of_current_gym()) OR "trainerId" = (SELECT app_current_staff_id())
              OR ("memberId" IS NOT NULL AND app_is_trainer_of("memberId"))))
  WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym())
         AND ((SELECT app_is_manager_of_current_gym()) OR "trainerId" = (SELECT app_current_staff_id())
              OR ("memberId" IS NOT NULL AND app_is_trainer_of("memberId"))));
CREATE POLICY staff_delete ON "DietPlan" FOR DELETE USING (
  "gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym())
  AND ((SELECT app_is_manager_of_current_gym()) OR "trainerId" = (SELECT app_current_staff_id())));
CREATE POLICY member_own_read ON "DietPlan" FOR SELECT USING (
  "gymId" = app_current_gym_id() AND "memberId" = (SELECT app_current_member_id()) AND status = 'ACTIVE');

-- Meals and their foods follow their plan (the subqueries are themselves filtered by RLS).
CREATE POLICY plan_visible_read ON "DietMeal" FOR SELECT USING (
  "gymId" = app_current_gym_id() AND EXISTS (SELECT 1 FROM "DietPlan" p WHERE p.id = "planId"));
CREATE POLICY plan_author_write ON "DietMeal" FOR ALL
  USING ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym())
         AND EXISTS (SELECT 1 FROM "DietPlan" p WHERE p.id = "planId"
                      AND ((SELECT app_is_manager_of_current_gym()) OR p."trainerId" = (SELECT app_current_staff_id()))))
  WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym())
         AND EXISTS (SELECT 1 FROM "DietPlan" p WHERE p.id = "planId"
                      AND ((SELECT app_is_manager_of_current_gym()) OR p."trainerId" = (SELECT app_current_staff_id()))));

CREATE POLICY plan_visible_read ON "DietMealItem" FOR SELECT USING (
  "gymId" = app_current_gym_id() AND EXISTS (SELECT 1 FROM "DietMeal" m WHERE m.id = "mealId"));
CREATE POLICY plan_author_write ON "DietMealItem" FOR ALL
  USING ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym())
         AND EXISTS (SELECT 1 FROM "DietMeal" m JOIN "DietPlan" p ON p.id = m."planId" WHERE m.id = "mealId"
                      AND ((SELECT app_is_manager_of_current_gym()) OR p."trainerId" = (SELECT app_current_staff_id()))))
  WITH CHECK ("gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym())
         AND EXISTS (SELECT 1 FROM "DietMeal" m JOIN "DietPlan" p ON p.id = m."planId" WHERE m.id = "mealId"
                      AND ((SELECT app_is_manager_of_current_gym()) OR p."trainerId" = (SELECT app_current_staff_id()))));

-- Logs: the member writes their own, only for meals of their own active plan; managers and the
-- member's trainers read them.
CREATE POLICY member_own_read ON "DietMealLog" FOR SELECT USING (
  "gymId" = app_current_gym_id() AND "memberId" = (SELECT app_current_member_id()));
CREATE POLICY member_own_insert ON "DietMealLog" FOR INSERT WITH CHECK (
  "gymId" = app_current_gym_id() AND "memberId" = (SELECT app_current_member_id())
  AND EXISTS (SELECT 1 FROM "DietMeal" m WHERE m.id = "mealId"));
CREATE POLICY member_own_update ON "DietMealLog" FOR UPDATE
  USING ("gymId" = app_current_gym_id() AND "memberId" = (SELECT app_current_member_id()))
  WITH CHECK ("gymId" = app_current_gym_id() AND "memberId" = (SELECT app_current_member_id())
              AND EXISTS (SELECT 1 FROM "DietMeal" m WHERE m.id = "mealId"));
CREATE POLICY member_own_delete ON "DietMealLog" FOR DELETE USING (
  "gymId" = app_current_gym_id() AND "memberId" = (SELECT app_current_member_id()));
CREATE POLICY staff_read ON "DietMealLog" FOR SELECT USING (
  "gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym())
  AND ((SELECT app_is_manager_of_current_gym()) OR app_is_trainer_of("memberId")));

CREATE POLICY member_own_read ON "DietDayLog" FOR SELECT USING (
  "gymId" = app_current_gym_id() AND "memberId" = (SELECT app_current_member_id()));
CREATE POLICY member_own_insert ON "DietDayLog" FOR INSERT WITH CHECK (
  "gymId" = app_current_gym_id() AND "memberId" = (SELECT app_current_member_id()));
CREATE POLICY member_own_update ON "DietDayLog" FOR UPDATE
  USING ("gymId" = app_current_gym_id() AND "memberId" = (SELECT app_current_member_id()))
  WITH CHECK ("gymId" = app_current_gym_id() AND "memberId" = (SELECT app_current_member_id()));
CREATE POLICY staff_read ON "DietDayLog" FOR SELECT USING (
  "gymId" = app_current_gym_id() AND (SELECT app_is_staff_of_current_gym())
  AND ((SELECT app_is_manager_of_current_gym()) OR app_is_trainer_of("memberId")));

-- ═══════════════════════════ Erasure ═══════════════════════════
-- Erasing a member's fitness data now covers their diet plans, logs and meal photos too.

CREATE OR REPLACE FUNCTION erase_member_fitness_data(p_member_id text)
RETURNS TABLE (storage_key text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp AS $$
DECLARE v_user text;
BEGIN
  IF NOT (SELECT app_is_manager_of_current_gym())
     OR NOT EXISTS (SELECT 1 FROM "AccountDeletionRequest" r WHERE r."memberId" = p_member_id AND r."gymId" = app_current_gym_id() AND r.status = 'REQUESTED') THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  SELECT a."userId" INTO v_user FROM "MemberAccount" a WHERE a."memberId" = p_member_id AND a."gymId" = app_current_gym_id();
  DELETE FROM "ProgressEntry" WHERE "memberId" = p_member_id AND "gymId" = app_current_gym_id();
  DELETE FROM "WorkoutCompletion" WHERE "memberId" = p_member_id AND "gymId" = app_current_gym_id();
  DELETE FROM "TrainerClientNote" WHERE "memberId" = p_member_id AND "gymId" = app_current_gym_id();
  DELETE FROM "WorkoutPlan" WHERE "memberId" = p_member_id AND "gymId" = app_current_gym_id();
  DELETE FROM "DietDayLog" WHERE "memberId" = p_member_id AND "gymId" = app_current_gym_id();
  UPDATE "TrainerClient" SET "targetsEnc" = NULL WHERE "memberId" = p_member_id AND "gymId" = app_current_gym_id();
  UPDATE "PtAssignmentHistory" SET "targetsEnc" = NULL WHERE "memberId" = p_member_id AND "gymId" = app_current_gym_id();
  IF v_user IS NOT NULL THEN
    DELETE FROM "Notification" WHERE "recipientUserId" = v_user AND "gymId" = app_current_gym_id();
    DELETE FROM "PushToken" WHERE "userId" = v_user AND "gymId" = app_current_gym_id();
    DELETE FROM "NotificationPreference" WHERE "userId" = v_user AND "gymId" = app_current_gym_id();
  END IF;
  RETURN QUERY DELETE FROM "DietMealLog" WHERE "memberId" = p_member_id AND "gymId" = app_current_gym_id() AND "photoKey" IS NOT NULL RETURNING "photoKey";
  DELETE FROM "DietMealLog" WHERE "memberId" = p_member_id AND "gymId" = app_current_gym_id();
  DELETE FROM "DietPlan" WHERE "memberId" = p_member_id AND "gymId" = app_current_gym_id();
  RETURN QUERY DELETE FROM "ProgressPhoto" WHERE "memberId" = p_member_id AND "gymId" = app_current_gym_id() RETURNING "storageKey";
END $$;
REVOKE ALL ON FUNCTION erase_member_fitness_data(text) FROM PUBLIC;

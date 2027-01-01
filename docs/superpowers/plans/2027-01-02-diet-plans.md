# Diet plans with a food library: implementation plan

**Goal:** Trainers build diet plans from a food library with photos, give them to members, and see how well members follow them. Members see today's meals in the phone app, tick them, swap to allowed foods, count water and get a shopping list.

**Design (approved 2027-01-02):** https://claude.ai/artifact/9V2ec3ftrUzt5k5fW9BxW9

**Branch:** `feat/diet-plans`, stacked on `feat/door-log` (itself on `feat/offers-extend`), so the member page and nav changes don't conflict.

## Decisions

- **Who:** anyone with `workouts.manage` (owner, manager, trainer). Same visibility as workout plans: managers and owners see every plan; a trainer sees plans they wrote and plans of their own clients. Front desk doesn't see diet plans. No subscription flag: available on every plan, like workout plans.
- **Food library** is per gym (`DietFood`). 34 built-in Indian foods (`packages/shared/src/domain/diet.ts`, photos in `public/foods/<key>.jpg`) are copied into a gym's library the first time anyone opens it (`builtinKey`). Gyms edit values, archive foods, add their own with a photo (a `FileAsset` of kind `FOOD_PHOTO`).
- **Photo credits:** built-in photos come from Wikimedia Commons under CC BY, CC BY-SA or public domain. The Food library links to a credits list (author, licence, source file) as the licences require.
- **Nutrition numbers:** kcal as whole numbers; protein, carbs and fat in tenths of a gram (`proteinDg`). Quantities are portions in tenths (`qtyTenths`, 5 = half a portion).
- **Plans:** a template has no member. Giving one to a member copies it (like workout plans) and archives the member's previous active diet plan: at most one active diet plan per member (partial unique index).
- **Days:** a plan has workout-day meals and, if `hasRestDay`, separate rest-day meals. Targets: calories, protein, carbs, fat; rest day may have its own calories and carbs.
- **Swaps:** each meal has foods and "or swap with" foods (`isSwap`). The member can only swap to those.
- **Member logs:** per meal per date: as planned, swapped (with the food), or skipped; optional meal photo (private, like progress photos). Per date: water glasses (250 ml) and whether it's a workout or rest day.
- **Shopping list:** for the next N days (3 or 7), each food's total portions, grouped by category. No invented grocery units.
- **Followed %:** logged meals that were "as planned" or "swapped" ÷ meals planned on past and today's dates in the week (future meals don't count).
- **Erasure:** `erase_member_fitness_data` also deletes the member's diet plans, logs and meal photos.

## Tasks

1. **Domain** (`packages/shared/src/domain/diet.ts`): built-in catalogue with credits, categories and labels, portion and nutrition maths (totals per meal and day, target state, protein tip), qty labels, followed %, shopping list. Unit tests.
2. **Schema + migration** `20270102000000_diet_plans`: enums, `DietFood`, `DietPlan`, `DietMeal`, `DietMealItem`, `DietMealLog`, `DietDayLog`, `FileKind.FOOD_PHOTO`, checks, RLS (mirrors workout plans; foods readable by staff and the gym's members), erasure function. Isolation matrix and RLS tests.
3. **Services** (`src/server/services/diet/`): food library (ensure built-ins, list/filter, create, update, archive, photo upload), plans (list, get, create, update, give to member, archive), member diet view for staff (plan, week grid, weight, history), member app (today, log meal, undo, water, day type, shopping list, meal photo), trainer check (clients by followed %). Integration tests.
4. **Web**: nav item "Diet plans" under Classes; `/diet` (plans list), `/diet/foods` (library with photo cards, filters, detail panel, add/edit dialog, credits), `/diet/new` and `/diet/[planId]` (builder with live totals), give-to-member dialog, print view, member page "Diet" tab.
5. **Mobile API**: member `GET /member/diet`, meal log POST/DELETE, water, day type, shopping list, meal photo upload, custom food photo; trainer `GET /trainer/diet/check`. Tests.
6. **Phone app**: member Today's diet screen (ring, water, meals, tick), meal screen with swaps and photo, shopping list, Home card; staff Diet check screen. Jest tests.
7. **Seed**: demo foods + 2 templates + one member plan with logs for the dev/test seed (never run on prod or dev DB by me).
8. **Review** of the whole branch, fixes with tests, full suites.

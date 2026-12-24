# Home Refresh Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a light-only member app with a better Home: a photo-and-avatar member card, shop products on Home, and member gender, plus the More-tab fix.

**Architecture:**
- Gender is a nullable enum on `Member`, set on the web form and by members through a SECURITY DEFINER function.
- Members upload their own profile photo through a new mobile endpoint. It reuses `processPhoto` and the `MEMBER_PHOTO` file kind; `FileAsset.uploadedById` becomes nullable.
- The app forces the light colour scheme. Home reuses the shop catalogue query.

**Tech Stack:** Next.js 16, Prisma 7, Postgres RLS, Expo 55 / expo-router, NativeWind, RNTL + jest, vitest.

**Spec:** docs/superpowers/specs/2026-12-24-home-refresh-design.md

## Global Constraints

- Gender values: `MALE`, `FEMALE`, `OTHER`. Nullable; null means "not set" and shows the neutral avatar.
- Web labels: "Gender" with options "Not set", "Male", "Female", "Other". App labels: "Male", "Female", "Other".
- Profile photo: JPEG, PNG or WebP up to 8 MB, processed by `processPhoto` (rotate, resize, strip metadata, JPEG out).
- Photo links are signed 5-minute paths via `signedFilePath`.
- Members touch only their own row: `app_current_member_id()` inside SECURITY DEFINER functions; never trust an id from the request.
- Audit actions: `member.photo_update` (existing action name; member actor) and `member.gender_update`.
- Never run db:seed. Migrations via `npm run db:migrate`.
- Mobile: no `dark:` styling is relied on after this; the scheme is forced to light.

## Review Focus

1. A member can't set another member's photo or gender, even by crafting requests. Covered by a cross-member test in Task 2.
2. The old profile photo file is removed when replaced, and the new file is removed if the database step fails. Test in Task 2.
3. A member can read their own photo link but not another member's (RLS on FileAsset). Test in Task 2.
4. Home with the shop on but zero products hides the products section; shop off hides it entirely. Test in Task 4.
5. The More tab shows the More menu after Studio was opened from Home. Test in Task 3.

---

### Task 1: Gender on members (database and web form)

**Files:**
- Modify: `prisma/schema.prisma` (enum `Gender`; `Member.gender Gender?`; `FileAsset.uploadedById String?` with optional relation)
- Create: `prisma/migrations/20261224130000_member_gender/migration.sql`
- Modify: `packages/shared/src/domain/` (new `gender.ts`: `GENDERS`, `GENDER_LABELS`), `packages/shared/src/validation/members.ts` (`gender` optional in `memberSchema`)
- Modify: member create/update services in `src/server/services/members/` and the web member form under `src/app/g/[gymSlug]/members/`
- Test: `tests/integration/members-gender.test.ts`, `tests/unit/` validation case

**Interfaces:**
- Produces: `Gender` Prisma enum; `GENDERS = ["MALE","FEMALE","OTHER"] as const`; `memberSchema.gender: z.enum(GENDERS).nullable().optional()`

- [ ] Step 1: write tests: creating a member with gender FEMALE stores it; editing to null clears it; an invalid value is a 422/field error.
- [ ] Step 2: run them and watch them fail.
- [ ] Step 3: schema, migration (`npx prisma migrate diff`), `npx prisma generate`, `npm run db:migrate`; wire the service and the form select.
- [ ] Step 4: tests pass; tsc clean.
- [ ] Step 5: commit `feat(members): gender on members`.

### Task 2: Member profile photo and gender API

**Files:**
- Create: `prisma/migrations/20261224130100_member_profile/migration.sql`:
  - `member_set_own_photo(p_storage_key text, p_mime text, p_size int, p_sha text) RETURNS TABLE(file_id text, old_storage_key text)`;
  - `member_set_own_gender(p_gender "Gender")`;
  - FileAsset policy `member_read_own_photo` (kind MEMBER_PHOTO and the id equals the current member's `photoFileId`);
  - grants.
- Create: `src/server/services/member-profile.ts` (`uploadOwnPhoto(ctx, raw)`, `setOwnGender(ctx, gender)`)
- Modify: `src/server/services/member-files.ts` (allow the member's own `MEMBER_PHOTO`), `src/server/services/member-app.ts` (`summary()` adds `photoUrl`, `gender`)
- Modify: `packages/shared/src/api/contract.ts`:
  - `memberProfilePhoto` POST `/member/profile/photo` (upload field "photo", 8 MB, 201 → `{ photoUrl }`);
  - `memberProfile` PATCH `/member/profile` (body `{ gender }` → `{ gender }`).
- Modify: `schemas.ts` (`memberSummarySchema` gains `photoUrl: string|null`, `gender: enum|null`)
- Create: routes under `src/app/api/mobile/v1/member/profile/`; regenerate OpenAPI
- Test: `tests/integration/mobile-member-profile.test.ts`; update the isolation matrix if the new endpoints need entries.

**Interfaces:**
- Consumes: `processPhoto` from `src/server/services/fitness/progress.ts`, `signedFilePath`, `inMemberAction`.
- Produces: card/membership `member.photoUrl`, `member.gender`; the two endpoints above.

- [ ] Step 1: tests:
  - upload sets the photo, and the card's `photoUrl` opens the image through the signed `/files/` route;
  - a second upload replaces it and removes the old file from storage;
  - PATCH gender updates the card;
  - another member can't read the first member's photo file (404);
  - the functions only ever touch the current member (call as member B, check member A unchanged);
  - a non-image is a 422;
  - a failed database step leaves no stored file.
- [ ] Step 2: watch them fail.
- [ ] Step 3: implement.
- [ ] Step 4: pass; OpenAPI regenerated; tsc clean.
- [ ] Step 5: commit `feat(mobile): members set their own photo and gender`.

### Task 3: Light theme everywhere and the More tab fix

**Files:**
- Modify: `mobile/app.config.ts` (`userInterfaceStyle: "light"`), `mobile/src/app/_layout.tsx` (force light: NativeWind `colorScheme.set("light")`, light navigation theme, dark status bar text), `mobile/src/components/progress-chart.tsx` (light)
- Modify: Studio screens and components (`more/studio/*`, `components/studio/*`, the Studio header in `more/_layout.tsx`) to the light palette. The player stays black.
- Modify: `mobile/src/app/(app)/_layout.tsx` (the More tab gets `popToTopOnBlur: true`)
- Test: `mobile/tests/theme.test.tsx` (the root forces light even when the system reports dark), the More-tab case in `mobile/tests/studio.test.tsx` or a layout test

- [ ] Step 1: tests (system scheme mocked to dark: root renders the light theme; More tab options include popToTopOnBlur).
- [ ] Step 2: watch them fail.
- [ ] Step 3: implement.
- [ ] Step 4: mobile tests, tsc and eslint pass.
- [ ] Step 5: commit `feat(mobile): light theme always; More tab resets`.

### Task 4: New Home: member card and shop products

**Files:**
- Modify: `mobile/src/components/home/member-card.tsx`:
  - photo or avatar with a **+** badge;
  - the sheet: "Choose photo" (expo-image-picker, square crop) and "Gender: Male / Female / Other";
  - remove "Check-in card".
- Create: `mobile/src/components/home/avatar.tsx` (bundled SVG avatars via react-native-svg if present, otherwise drawn with Views), `mobile/src/components/home/shop-strip.tsx` (up to 10 products, add-to-cart via the existing cart, option sheet, a "Gym shop" button)
- Modify: `mobile/src/app/(app)/home.tsx` (replace the old shop link card with ShopStrip), `mobile/src/lib/member-queries.ts` (`useUploadProfilePhoto`, `useSetGender`, invalidating "membership" and "card")
- Test: `mobile/tests/home-refresh.test.tsx`

- [ ] Step 1: tests:
  - avatar label "Profile photo" or "Add a profile photo";
  - choosing a gender calls PATCH and shows the matching avatar;
  - no "Check-in card" button;
  - the products row shows names and prices and the "Gym shop" button navigates;
  - zero products hides the row;
  - shop off hides it.
- [ ] Step 2: watch them fail.
- [ ] Step 3: implement.
- [ ] Step 4: the whole mobile suite passes; tsc and eslint pass.
- [ ] Step 5: commit `feat(mobile): new Home member card and shop row`.

### Task 5: Docs and full verification

- [ ] Update the README member app section (light theme, profile photo, gender), then run the full vitest suite, web tsc and eslint, and mobile jest, tsc and eslint.
- [ ] Commit `docs(mobile): Home refresh notes`.

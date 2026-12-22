# Member Home Screen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give members a Home tab (member card, promo banners, announcements, progress chart, bell and cart), with banners that owners and managers manage on the web.

**Architecture:** Home is made of independent sections (approach B). Most reuse existing member requests (`memberCard`, `announcements`, `memberProgress`, `memberAttendance`, inbox unread, `useCart`). Two new member endpoints cover the rest: `/member/home/banners` and `/member/home/summary`. A new tenant table, `HomeBanner`, comes with RLS, staff services, a web admin page, and a member read policy. The mobile tab list becomes runtime (`tabsFor(role, gym)`).

**Tech Stack:** Next.js 16 server components and `gymAction`, Prisma 7 with Postgres FORCE RLS, Vitest (unit and integration), Playwright, Expo Router, React Query, jest-expo with RNTL v14 (`fireEvent` is async, so await it).

**Spec:** `docs/superpowers/specs/2026-12-22-member-home-design.md`

## Global Constraints

- Read `node_modules/next/dist/docs/` before writing pages or routes (AGENTS.md). Next.js 16 differs from older versions.
- Migrations go through `npm run db:migrate`. Never run db:seed on dev or prod. A new enum value can't be used in the migration that adds it: `FileKind.HOME_BANNER` gets one migration, and the policy that uses it a second.
- Tests run from `C:/superkalai/crm-admin-portal` with an uppercase `C:`. Never run integration tests while Playwright runs.
- Every new tenant table needs seed rows (isolation matrix). Every new mobile endpoint needs `A.<param>` ids and `sampleBody` entries in `tests/integration/mobile-api-matrix.test.ts`, and must return 404 or 403 across gyms.
- Mobile API responses are parsed by contract schemas: dates are ISO strings.
- Banner limits:
  - text lengths: label ≤24, title ≤60 (required for DESIGNED), subtitle ≤90, buttonText ≤20, altText ≤120 (required for IMAGE)
  - at most **5** active banners (active, not deleted, end date not passed; scheduled banners count)
  - image: JPEG, PNG or WebP up to 2 MB, checked by its bytes, no resizing
- Banner themes are fixed (`BRAND`, `DARK`, `SUNNY`), and the text on each must pass contrast.
- Tap targets: `NONE | PRODUCT | SHOP | CLASSES | ANNOUNCEMENT`. No outside links. All members see the same banners. Banners come with every plan (no plan flag). Creating a banner sends no notification.
- New permission `banners.manage` goes to OWNER and MANAGER. Writes respect read-only and support mode (`assertWritable`).
- "Today" for banner dates and "this month" for visits use the gym's `timezone`.
- Member tabs: `home`, `classes`, `workouts`, then `shop` when `gym.shop` (otherwise `progress`), then `more`. Staff tabs don't change. `homeTab(MEMBER)` = `home`. `card` stays declared as a route but is hidden for members.
- No Studio row, and no "favourites" icon. **Renew plan** opens a sheet: "Renew at the front desk" plus the gym's phone (tap to call) and address when set.
- Copy is plain and friendly. Touch targets are 44 pt, and icon buttons have labels.

## Review Focus

1. **A banner whose target goes away.** The product is archived, hidden or out of the plan, or the announcement is deleted or made staff-only. Members must not see the banner, and the web list says why ("Hidden: product not in the shop"). Covered by the Task 4 test `skips banners whose target is gone`.
2. **Banner dates at the edges of the gym's day.** In Asia/Kolkata just after midnight, a banner ending yesterday is gone and one starting today is live, judged by gym-local dates, not UTC. Covered by the Task 1 test `bannerStatus uses gym-local dates`.
3. **Two managers activating a 6th banner at the same moment.** Exactly one succeeds. Covered by the Task 3 test `concurrent activation keeps the cap at 5`.
4. **A frozen, ended or missing plan on the member card.** The card must not show nonsense days. Frozen shows "Frozen", none shows "No active plan", and the numbers agree with the Membership screen. Covered by the Task 4 test `summary matches the membership screen`.
5. **Cross-gym access to a banner or its image.** A member of gym B can't read gym A's banners or image file, and a staff id from another gym gets 404. Covered by the Task 2 RLS tests and the Task 6 matrix.

---

### Task 1: Shared banner rules, validation and member tabs

**Files:**
- Create: `packages/shared/src/domain/banners.ts`, `packages/shared/src/validation/banners.ts`
- Modify: `mobile/src/nav/tabs.ts`
- Test: `tests/unit/banners-domain.test.ts`, `mobile/tests/staff.test.tsx` (extend the existing tab tests)

**Interfaces:**
- Produces:
  - `BANNER_THEMES = ["BRAND","DARK","SUNNY"] as const`
  - `BANNER_ACTIONS = ["NONE","PRODUCT","SHOP","CLASSES","ANNOUNCEMENT"] as const`
  - `BANNER_KINDS = ["DESIGNED","IMAGE"] as const`
  - `BANNER_LIMITS = { maxActive: 5, label: 24, title: 60, subtitle: 90, button: 20, alt: 120 }`
  - `defaultButtonText(action): string | null`, with values PRODUCT "Add to cart", SHOP "Shop now", CLASSES "See classes", ANNOUNCEMENT "Read more", NONE null
  - `type BannerStatus = "live" | "scheduled" | "ended" | "off" | "target_missing"`
  - `bannerStatus(b: { isActive: boolean; startsOn: string | null; endsOn: string | null }, todayLocal: string, targetOk: boolean): BannerStatus`. Priority: `off` → `ended` → `scheduled` → `target_missing` → `live`. Dates are `YYYY-MM-DD` strings and both ends are inclusive.
  - `countsTowardCap(b, todayLocal): boolean`: active, not deleted, and not ended.
  - Validation:
    - `homeBannerSchema`: a discriminated union on `kind`, with shared fields `action`, `productId?`, `announcementId?`, `buttonText?`, `startsOn?`, `endsOn?`, `isActive` (default true)
    - DESIGNED adds `label?`, `title`, `subtitle?`, `theme`
    - IMAGE adds `altText`
    - refinements: PRODUCT needs `productId`, ANNOUNCEMENT needs `announcementId`, `endsOn ≥ startsOn`
    - optional texts are nullish and become null
  - `bannerIdSchema`, `moveBannerSchema { bannerId, direction: "up" | "down" }`
  - Mobile: `tabsFor(role, gym?: { shop?: boolean } | null)`, `routesFor(role, gym?)`, `homeTab(role)`. Members get `["home","classes","workouts", gym?.shop ? "shop" : "progress","more"]`. `EXTRA_ROUTES_BY_ROLE.MEMBER = ["card", "progress" | "shop" (the one not shown)]`. `TabKey` gains `"home"` and `"shop"`, with `TAB_META.home = { title: "Home", icon: "home-outline", iconActive: "home" }` and `TAB_META.shop = { title: "Shop", icon: "bag-handle-outline", iconActive: "bag-handle" }`.

- [ ] **Step 1: Failing unit tests** in `tests/unit/banners-domain.test.ts`:
  - `bannerStatus uses gym-local dates`:
    - `bannerStatus({isActive:true,startsOn:"2026-12-23",endsOn:null},"2026-12-23",true) === "live"`
    - with `endsOn:"2026-12-22"` and today `"2026-12-23"` → `"ended"`
    - `startsOn:"2026-12-24"` → `"scheduled"`
    - `isActive:false` → `"off"`
    - `targetOk:false` → `"target_missing"`
  - `countsTowardCap counts scheduled, not ended`
  - `defaultButtonText` returns the 5 values above
  - `homeBannerSchema`:
    - a DESIGNED banner without a title is rejected
    - an IMAGE banner without altText is rejected
    - PRODUCT without productId is rejected
    - `endsOn < startsOn` is rejected
    - a 61-character title is rejected
    - `label: ""` becomes `null`

  In `mobile/tests/staff.test.tsx`, add `member tabs follow the shop`:
  - `tabsFor("MEMBER",{shop:true})` equals `["home","classes","workouts","shop","more"]`
  - with `{shop:false}`, the 4th tab is `"progress"`
  - `homeTab("MEMBER") === "home"`
  - `routesFor("MEMBER",{shop:true})` contains `"card"` and `"progress"`
  - `tabsFor("OWNER",{shop:true})` is unchanged
- [ ] **Step 2: Run** `npx vitest run tests/unit/banners-domain.test.ts` and `cd mobile && npx jest tests/staff.test.tsx`. Expected: FAIL (modules or functions missing).
- [ ] **Step 3: Implement** the domain and validation files (same style as `domain/shop.ts` and `validation/shop.ts`). Update `tabs.ts` and its callers (`src/app/(app)/_layout.tsx`, `src/app/index.tsx`) to pass `session.gym`. The Home route file itself is created in Task 7. For now, add a placeholder `src/app/(app)/home.tsx` and `src/app/(app)/shop.tsx` exporting a minimal screen, so routes resolve. Task 7 replaces both.
- [ ] **Step 4: Run** both. Expected: PASS. Also `cd mobile && npx tsc --noEmit`. The typed routes are generated: regenerate them by starting `npx expo start --offline --port 8099` briefly, then stop only that process.
- [ ] **Step 5: Commit** `feat(home): banner rules, validation and member tabs`.

### Task 2: HomeBanner table, RLS, permission, seed

**Files:**
- Modify: `prisma/schema.prisma`, `packages/shared/src/domain/permissions.ts`, `src/server/storage/*` (storage key kind `"home-banner"`), `prisma/seed.ts`, `prisma/seed/` (new `banners.ts`)
- Create: migrations `20261223100000_home_banners`, `20261223100100_home_banner_photos`
- Test: `tests/integration/banners-rls.test.ts`, `tests/integration/isolation-matrix.test.ts` (existing; must pass)

**Interfaces:**
- Produces:
  - Prisma model `HomeBanner`, with these fields:
    - `id`, `gymId`
    - `kind BannerKind`, `theme BannerTheme?`
    - `label?`, `title?`, `subtitle?`, `altText?`
    - `imageFileId?` (relation to FileAsset), `action BannerAction`
    - `productId?` (relation to ShopProduct), `announcementId?` (relation to Announcement, onDelete SetNull)
    - `buttonText?`, `startsOn DateTime? @db.Date`, `endsOn DateTime? @db.Date`
    - `sortOrder Int`, `isActive Boolean`, `deletedAt?`
    - `createdById`, `createdAt`, `updatedAt`
    - `@@index([gymId, sortOrder])`
  - Enums `BannerKind`, `BannerTheme`, `BannerAction`, and `FileKind.HOME_BANNER`.
  - Permission `banners.manage` for OWNER and MANAGER.
- Migration content:
  - the standard tenant RLS loop
  - member policy `member_read_banner`: SELECT where gym matches and `deletedAt IS NULL AND "isActive"`
  - CHECK constraints on text lengths and the kind-specific requirements
  - the second migration adds FileAsset policy `member_read_banner_image` (kind HOME_BANNER, same gym)

- [ ] **Step 1: Failing tests** in `banners-rls.test.ts`:
  - `staff of gym A see only gym A banners`
  - `a member reads active banners of their gym only`: inactive and deleted rows are hidden, and gym B rows are hidden
  - `members can't write banners`
  - `a member reads a banner image of their gym, not another gym's`
  - `CHECK rejects a DESIGNED banner without title`
- [ ] **Step 2: Run** `npx vitest run tests/integration/banners-rls.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the schema, both migrations (generate with `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script`, then add RLS by hand), the permission, storage kind and seed (2 DESIGNED banners per seeded gym, actions SHOP and NONE). Then run `npm run db:migrate` (dev DB, no seed).
- [ ] **Step 4: Run** `npx vitest run tests/integration/banners-rls.test.ts tests/integration/isolation-matrix.test.ts tests/unit`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(home): banners table, RLS and permission`.

### Task 3: Staff banner services

**Files:**
- Create: `src/server/services/banners/manage.ts`, `src/server/services/banners/views.ts`
- Test: `tests/integration/home-banners.test.ts`

**Interfaces:**
- Consumes: Task 1 (`bannerStatus`, `countsTowardCap`, `homeBannerSchema`, `BANNER_LIMITS`) and Task 2 (the model).
- Produces:
  - `type BannerView = { id; kind; theme; label; title; subtitle; altText; imageUrl: string | null; action; productId; productName: string | null; announcementId; announcementTitle: string | null; buttonText: string | null; startsOn: string | null; endsOn: string | null; sortOrder; isActive; status: BannerStatus }`
  - `listBanners(ctx): Promise<BannerView[]>`: requires banners.manage, sorted by sortOrder, with status computed using `targetOk` (product: shop in the plan, product visible and not archived; announcement: exists and audience is EVERYONE or MEMBERS)
  - `saveBanner(ctx, input, bannerId?): Promise<{ id }>`
  - `setBannerActive(ctx, bannerId, isActive)`
  - `moveBanner(ctx, bannerId, direction)`
  - `deleteBanner(ctx, bannerId)`: soft delete; removes the image file
  - `setBannerImage(ctx, bannerId, file)`: checks the banner exists first, then inspects the bytes; replacing an image removes the old file
  - Every write: `assertCan(banners.manage)` plus `assertWritable` plus an audit row with field names only. The cap check locks the gym's banner rows (`SELECT ... FOR UPDATE` via `$queryRaw`) before counting.
  - Errors: over the cap → `ValidationError("You can have up to 5 banners on at once. Turn one off first.")`. Product not in this gym, or announcement for staff only → ValidationError on that field.

- [ ] **Step 1: Failing tests:**
  - `owner creates a designed banner; desk and trainer can't` (403-equivalent ForbiddenError)
  - `the 6th active banner is refused, a scheduled one counts, an ended one doesn't`
  - `concurrent activation keeps the cap at 5`: two `setBannerActive` calls in parallel with 4 already active; exactly one succeeds
  - `listBanners marks a banner whose product was archived as target_missing`
  - `move swaps order`
  - `delete hides it and removes the image file`
  - `a support session can't write` (GymReadOnlyError)
  - `image must be a real image under 2 MB`
- [ ] **Step 2: Run** `npx vitest run tests/integration/home-banners.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Follow `src/server/services/shop/products.ts` for permissions, images and audit.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(home): banner services`.

### Task 4: Member home services

**Files:**
- Create: `src/server/services/member-home.ts`
- Test: `tests/integration/member-home.test.ts`

**Interfaces:**
- Produces:
  - `memberHomeBanners(ctx: MemberContext): Promise<{ banners: MemberBannerView[] }>`, where
    `MemberBannerView = { id; kind; theme; label; title; subtitle; altText; imageUrl: string | null; imageKey: string | null; action; buttonText: string; product: { id; name; priceMinor; currency; options: string[]; inStock: boolean } | null; announcementId: string | null }`.
    It returns only `live` banners, ordered. `buttonText` falls back to `defaultButtonText` (and is "" for NONE). `imageKey` is the file id, used for cache keys.
  - `memberHomeSummary(ctx): Promise<{ planName: string | null; state: "active" | "frozen" | "none"; daysLeft: number | null; visitsThisMonth: number; nextClass: { name: string; startsAt: string } | null }>`. It reuses `loadMemberships`, `currentMembership` and `view` from `member-app.ts` (export what's needed). A frozen plan gives `daysLeft: null, state: "frozen"`. Visits are CheckIn rows for this member in the gym-local month. The next class is the earliest future booking that is BOOKED (not waitlisted or cancelled).

- [ ] **Step 1: Failing tests:**
  - `members see live banners in order, with product details`
  - `skips banners whose target is gone`: archived product, a plan without the shop, an announcement deleted or made STAFF
  - `skips scheduled and ended banners using the gym's timezone`
  - `summary matches the membership screen`: daysLeft equals `memberMembership(ctx).current.daysRemaining`; frozen → state frozen; no membership → none
  - `visits count this gym-local month only`
  - `next class ignores waitlisted and cancelled bookings`
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** Sign image URLs like `mobileProduct` does in `src/server/mobile/shop.ts`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(home): member home services`.

### Task 5: Web admin "Home banners"

**Files:**
- Create: `src/app/g/[gymSlug]/banners/page.tsx`, `banners/actions.ts`, `banners/banner-dialog.tsx`, `banners/banner-row.tsx`, `banners/banner-preview.tsx`
- Modify: `src/app/g/[gymSlug]/nav-config.ts` (item "Home banners" after Announcements, icon `"banners"` mapped to lucide `GalleryHorizontal` in `gym-shell.tsx`, permission `banners.manage`)
- Test: `tests/e2e/home-banners.spec.ts`

**Interfaces:**
- Consumes: Task 3 services.
- Produces:
  - actions `saveBannerAction`, `setBannerActiveAction`, `moveBannerAction`, `deleteBannerAction`, `uploadBannerImageAction`, `removeBannerImageAction` (via `gymAction`)
  - UI copy:
    - button "Add banner"; dialog radios "Designed for me" / "My image"
    - fields "Label (optional)", "Title", "Line (optional)", "Colour", "Image", "Description for screen readers", "When tapped", "Button text (optional)", "Show from (optional)", "Show until (optional)"
    - save button "Save banner"
    - row switch aria `On: <title or alt>`; move buttons `Move up: …` / `Move down: …`
    - status badges "Live", "Scheduled", "Ended", "Off", "Hidden: product not in the shop" / "Hidden: announcement removed"
  - The live preview mirrors the mobile banner (theme colours, label, title, line, button).

- [ ] **Step 1: Failing e2e:** `owner adds a designed banner, sees it Live, turns it off, and a manager-less desk user can't open the page`. The test logs in as the seeded owner, adds the banner with action Shop, checks the "Live" badge, toggles the switch to "Off", then logs in as desk and expects AccessDenied.
- [ ] **Step 2: Run** `npx playwright test tests/e2e/home-banners.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Follow `shop/products` for the dialog, photo upload, switches and read-only handling.
- [ ] **Step 4: Run.** Expected: PASS. Also `npx tsc --noEmit -p .` and eslint on the new folder.
- [ ] **Step 5: Commit** `feat(home): web banner admin`.

### Task 6: Mobile API

**Files:**
- Modify: `packages/shared/src/api/schemas.ts`, `packages/shared/src/api/contract.ts`, `packages/shared/openapi.json` (`npm run openapi:generate`), `tests/integration/mobile-api-matrix.test.ts`
- Create: `src/app/api/mobile/v1/member/home/banners/route.ts`, `.../member/home/summary/route.ts`
- Test: `tests/integration/mobile-home.test.ts`

**Interfaces:**
- Produces:
  - contract `memberHomeBanners` (GET `/member/home/banners`, response `memberHomeBannersResponseSchema`) and `memberHomeSummary` (GET `/member/home/summary`, response `memberHomeSummaryResponseSchema`), with tag "Home"
  - schemas mirror the Task 4 types; `nextClass.startsAt` is an ISO string
  - add `phone: string | null` and `address: string | null` to `currentGymSchema` (optional fields, filled for members), for the Renew sheet
- [ ] **Step 1: Failing tests:**
  - `a member gets live banners with a working image link`: fetch the signed URL and expect 200 image
  - `a member of gym B gets gym B banners only`
  - `staff tokens get 403 on member home endpoints`
  - `summary returns plan, visits and next class`
  - `current gym carries phone and address for members`
- [ ] **Step 2: Run** `npx vitest run tests/integration/mobile-home.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the routes with `mobileRoute` (member auth). Regenerate openapi and update the matrix.
- [ ] **Step 4: Run** `npx vitest run tests/integration/mobile-home.test.ts tests/integration/mobile-api-matrix.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(home): mobile API`.

### Task 7: Mobile Home screen

**Files:**
- Create:
  - `mobile/src/app/(app)/home.tsx`, `mobile/src/app/(app)/shop.tsx` (Shop tab: re-export of the shop catalogue screen)
  - `mobile/src/components/home/` with these files: `top-bar.tsx`, `member-card.tsx`, `banner-carousel.tsx`, `banner-card.tsx`, `announcements-preview.tsx`, `progress-preview.tsx`, `renew-sheet.tsx`
- Modify:
  - `mobile/src/lib/member-queries.ts` (`useHomeBanners`, `useHomeSummary`)
  - `mobile/src/app/(app)/more/announcements.tsx` (scroll to `?id=` param)
  - `mobile/src/app/(app)/more/index.tsx` (a "Progress" row for members when Progress isn't a tab; "Gym shop" row stays)
  - `mobile/src/app/(app)/_layout.tsx` (hidden routes via `href: null`)
- Test: `mobile/tests/home.test.tsx`

**Interfaces:**
- Consumes: Task 6 endpoints, Task 1 `tabsFor`, `useCart`, `OptionSheet` (from `components/shop/shop-ui`), `useUnreadCount`, `useMemberCard`, `ProgressChart` (`components/progress-chart.tsx`).
- Produces: accessibility labels the tests use:
  - `Notifications, N unread` (or `Notifications`)
  - `Cart, N item(s)`
  - `Check-in card`, `Renew plan`
  - each banner is a button labelled with its title (or altText); action buttons `Add <product name> to cart` / button text
  - `Show offer 2 of 3` dots
  - `See all announcements`, `Track progress`
  - chart toggle radios `Weight` / `Visits`

- [ ] **Step 1: Failing jest tests** in `home.test.tsx` (fetch routed by "METHOD path", as in `shop.test.tsx`; await every `fireEvent`):
  - `shows the member card from summary`: "18 days left", "14 visits this month", the next class name
  - `frozen plan shows Frozen and no plan shows No active plan`
  - `banner Add to cart adds a product without options` (AsyncStorage `cart:gym-a` gets the line, and the cart label becomes "Cart, 1 item")
  - `banner Add to cart opens the option sheet for a product with options`
  - `Read more opens the announcement`: `router.push({ pathname: "/more/announcements", params: { id: "a1" } })`
  - `a failing banners request still shows announcements and the card`
  - `Renew plan shows the gym phone`
  - `cart icon hidden when the gym has no shop`
- [ ] **Step 2: Run** `cd mobile && npx jest tests/home.test.tsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Sections render in this order: top bar, member card, banners, a shop link card (when `gym.shop`), announcements (first 2), progress.
  - The carousel uses a horizontal paged `FlatList` and auto-advances every 6 s only when `AccessibilityInfo.isReduceMotionEnabled()` is false, pausing on touch.
  - Images use `expo-image` with `cachePolicy="memory-disk"` and `recyclingKey={imageKey}`.
  - Visits per week are computed from `memberAttendance` over the last 8 weeks, in the gym's timezone.
  - The gym's brand colour comes from `useBrand`.
  - The theme palette is fixed: BRAND = brand bg with onBrand text; DARK = `#16130F` bg with white text; SUNNY = `#FDE68A` bg with `#16130F` text.
  - Then regenerate the typed routes as in Task 1.
- [ ] **Step 4: Run** `cd mobile && npx jest && npx tsc --noEmit` and eslint on the changed files. Expected: PASS.
- [ ] **Step 5: Commit** `feat(home): member home screen`.

### Task 8: Docs and full verification

**Files:** Create `docs/HOME_SCREEN.md` (sections, banners, rules, permissions, where the code lives). Add a feature-list section to `README.md` after the Gym shop section.

- [ ] **Step 1:** Run the full checks:
  - `npx vitest run`
  - `npx tsc --noEmit -p .`
  - `npx eslint . --ignore-pattern ".github/**"`
  - `npx playwright test tests/e2e/home-banners.spec.ts tests/e2e/shop.spec.ts`
  - `cd mobile && npx jest && npx tsc --noEmit`

  Expected: all green; report the counts.
- [ ] **Step 2: Commit** `docs(home): home screen guide`. Merging, pushing or deploying needs the user's go-ahead.

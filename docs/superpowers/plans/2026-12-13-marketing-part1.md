# Marketing Part 1 (Leads, board, auto-tracking) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Leads with a pipeline board, a public join page, trial visitors who can check in, and automatic stage moves on check-in and membership sale, with an overview of leads/trials/joins/revenue by source.

**Architecture:** New `Lead` + `LeadActivity` tables (tenant RLS like every other gym table). Booking a trial creates or links a `Member` with `prospect = true` and a membership on a per-gym built-in `TRIAL` plan, so every check-in path (desk, QR, eSSL punch) works unchanged. One hook module (`src/server/services/marketing/tracking.ts`) is called from `checkInMember`, `checkInFromPunch`, `sellMembership`, `voidInvoice` and member create/edit. The public `/join/{gym}` page writes through `SECURITY DEFINER` functions, like `/iclock`.

**Tech Stack:** Next.js (repo's version — read `node_modules/next/dist/docs/` before writing pages), Prisma, PostgreSQL 18 RLS, zod (packages/shared), vitest (unit + integration), Playwright.

**Spec:** `docs/MARKETING.md` (decisions 1–18 are referenced below as D1…D18). Reviewed screens: https://claude.ai/artifact/NdSMuvmydB1spKszAY4yQ1

## Global Constraints

- Schema `gym-admin-portal` (quote in raw SQL); app role `gym_app`; migrations with `npm run db:migrate`; never run `db:seed` against the dev DB (it truncates the user's gym "kalaigym").
- Phone: encrypt with `encryptField` and index with `phoneBlindIndex(gymId, phone)` exactly as members do; normalise with `normalisePhone` from `packages/shared/src/domain/phone.ts`.
- Every service starts with `assertCan(ctx, …)` and runs inside `inTenant(ctx, …)`; every mutation writes `recordAudit`.
- Plan flag `featureMarketing` (default false), feature key `marketing`, label "Marketing & leads".
- Permissions: `leads.view`, `leads.manage` → OWNER, MANAGER, FRONT_DESK; `marketing.manage` → OWNER, MANAGER. Trainers none.
- Trial length setting: 1–14 days, default 3. Join page off by default.
- Rate limits for the join page: 5 submissions per IP per hour, 3 per phone per day.
- Copy uses plain words (no "pipeline", "conversion funnel" in UI; "Joined", "Trial visited", etc. as in the canvas).
- Do not commit; the user commits (memory: "Don't commit without asking"). Replace each task's commit step with "stage nothing; report the files changed".

## Review Focus

1. A prospect (trial visitor) leaking into member numbers: the plan's member limit, dashboard active members, retention, "membership expiring" alerts, the members list default view, the sell-plan list showing "Free trial". → Task 3 tests each.
2. An eSSL fingerprint punch by a trial visitor: runs in **device context** (RLS `app.device_id`), so the hook must be allowed by device policies on `Lead`/`LeadActivity`, or it fails silently/rolls back the punch. → Task 2 policies, Task 6 test through `checkInFromPunch`.
3. Selling to a prospect when the gym is at its member limit must refuse before any row is written (no half sale). → Task 6 test.
4. The same phone submitted twice on the join page, or by a bot (honeypot filled, >5/h per IP) → one lead, a history entry, or a silent no-op. → Task 8 tests.
5. Voiding a joining invoice → lead back to its earlier stage, credit cleared, prospect restored only if no other paid membership. → Task 6 test.

---

### Task 1: Shared rules, validation, permissions, feature key

**Files:**
- Create: `packages/shared/src/domain/marketing.ts`, `packages/shared/src/validation/marketing.ts`
- Modify: `packages/shared/src/domain/permissions.ts` (add 3 permissions + role sets), `packages/shared/src/domain/plan-limits.ts` (`FeatureKey` += `"marketing"`, label), `packages/shared/src/domain/notifications.ts` (preference key `leads`, label "Leads", description "New enquiries and follow-ups due", `for: "staff"`; text builders below)
- Test: `tests/unit/marketing-domain.test.ts`

**Interfaces — Produces:**
- `LEAD_SOURCES = ["WALK_IN","PHONE","WEBSITE_FORM","REFERRAL","INSTAGRAM","FACEBOOK","GOOGLE","OTHER"] as const`, `type LeadSource`, `LEAD_SOURCE_LABELS: Record<LeadSource,string>` ("Walk-in","Phone call","Website join form","Member referral","Instagram","Facebook","Google","Other").
- `LEAD_STAGES = ["NEW","CONTACTED","TRIAL_BOOKED","TRIAL_VISITED","JOINED","LOST"] as const`, `type LeadStage`, `OPEN_STAGES: LeadStage[]` (first four), `LEAD_STAGE_LABELS`.
- `LOST_REASONS = ["PRICE","TOO_FAR","JOINED_ELSEWHERE","NO_RESPONSE","NOT_INTERESTED","OTHER"] as const` + labels.
- `LEAD_GOALS = ["WEIGHT_LOSS","MUSCLE_GAIN","GENERAL_FITNESS","SPORT","OTHER"]`, `PREFERRED_TIMES = ["MORNING","AFTERNOON","EVENING"]` + labels.
- `LEAD_ACTIVITY_KINDS = ["CREATED","NOTE","CALL","WHATSAPP","STAGE_CHANGED","ASSIGNED","FOLLOW_UP_SET","TRIAL_BOOKED","TRIAL_VISIT","TRIAL_ENDED","MATCHED_MEMBER","JOINED","JOIN_REVERSED","LOST","REOPENED","FORM_RESUBMITTED"]`.
- `canStaffMoveStage(from: LeadStage, to: LeadStage): boolean` — false when `to` is JOINED or LOST (LOST goes through markLost), false when `from` is JOINED, false when from === to; true otherwise (LOST→open allowed = reopen).
- `stageAfterTrialVisit(stage: LeadStage): LeadStage | null` → `"TRIAL_VISITED"` for NEW/CONTACTED/TRIAL_BOOKED, else null.
- `sourceFromParam(src: string | undefined): LeadSource | null` — case-insensitive: `instagram|ig`→INSTAGRAM, `facebook|fb`→FACEBOOK, `google`→GOOGLE, `website|web|site`→WEBSITE_FORM, `referral`→REFERRAL; else null.
- `conversionRate(part: number, whole: number): number` — whole 0 → 0; rounded whole percent.
- `TRIAL_DAYS = { min: 1, max: 14, default: 3 }`, `RESUBMIT_WINDOW_DAYS = 30`.
- `leadNewText(name: string, source: LeadSource)` → `{ title: "New lead", body: "<name> · <source label>" }`; `leadFollowUpText(name, note)` → `{ title: "Follow-up due", body: "<name>: <note>" }`; push text generic: `pushText` gets entries `LEAD_NEW: "You have a new lead"`, `LEAD_FOLLOW_UP_DUE: "A lead follow-up is due"`.
- Validation (zod): `leadInputSchema` {firstName 1–60, lastName 0–60, phone (required, the member `optionalPhone` rule but non-empty), email optional, source enum, sourceDetail ≤120, referredByMemberId optional (required when source REFERRAL), goal optional enum, preferredTime optional enum, interestedPlanId optional, note ≤1000, assignedToStaffId optional, marketingConsent boolean}; `leadUpdateSchema` (partial of the above + leadId); `moveStageSchema` {leadId, stage}; `markLostSchema` {leadId, reason enum, note ≤500}; `followUpSchema` {leadId, dueAt ISO local "YYYY-MM-DDTHH:mm", note 1–200} ; `logActivitySchema` {leadId, kind enum ["NOTE","CALL","WHATSAPP"], body ≤1000}; `bookTrialSchema` {leadId, startDate DateString, memberId optional (pick when several match), managerOverride boolean default false}; `joinFormSchema` {name 2–80, phone required, goal optional, preferredTime optional, consent boolean, website (honeypot, must be empty string or absent), src ≤40 optional, c ≤120 optional}; `marketingSettingsSchema` {joinFormEnabled boolean, trialDays int 1–14}.

- [ ] **Step 1: Write failing unit tests** in `tests/unit/marketing-domain.test.ts`:
  - `canStaffMoveStage("NEW","TRIAL_BOOKED")` true; `("TRIAL_VISITED","JOINED")` false; `("JOINED","CONTACTED")` false; `("LOST","CONTACTED")` true; `("NEW","LOST")` false; `("NEW","NEW")` false.
  - `stageAfterTrialVisit` NEW/CONTACTED/TRIAL_BOOKED → TRIAL_VISITED; TRIAL_VISITED/JOINED/LOST → null.
  - `sourceFromParam("IG")` INSTAGRAM, `("fb")` FACEBOOK, `("tiktok")` null, `(undefined)` null.
  - `conversionRate(14,31)` 45; `(1,0)` 0.
  - `joinFormSchema` rejects `website: "x"`; accepts a valid Indian mobile `"98765 43210"`; rejects `"123"`.
  - `markLostSchema` rejects missing reason; `leadInputSchema` rejects REFERRAL without `referredByMemberId`.
  - Permissions: FRONT_DESK has `leads.manage`, not `marketing.manage`; TRAINER has neither; MANAGER has all three.
- [ ] **Step 2:** `npx vitest run tests/unit/marketing-domain.test.ts` → FAIL (module not found).
- [ ] **Step 3:** Implement the files above.
- [ ] **Step 4:** Same command → PASS; `npm run typecheck` passes (callers of `FeatureKey` records like `FEATURE_LABELS` and `limits.ts` default features need `marketing: false` — fix compile errors in `src/server/plan/limits.ts:20`, `src/server/tenant/types.ts:10`, `src/server/tenant/resolve.ts:112` (map `plan.featureMarketing` — leave a `// set in Task 2` cast only if Prisma type not yet generated; Task 2 removes it)).
- [ ] **Step 5:** Report files changed.

### Task 2: Database — tables, columns, RLS, device policies, public functions

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20261213090000_marketing_leads/migration.sql` (generated by `prisma migrate dev --create-only` then hand-edited), `prisma/migrations/20261213090100_marketing_function_grants/migration.sql`
- Modify: `prisma/sql/002_grants.sql` (grant EXECUTE on the new functions to the app role, same block as the device functions), `tests/support/fixtures.ts` (`featureMarketing: true` on TEST plan), `src/app/admin/plans/plan-form.tsx` + `src/app/admin/plans/page.tsx` (+ the platform plan zod schema in `packages/shared/src/validation/platform.ts`) — add `["featureMarketing","Marketing & leads"]`
- Test: `tests/integration/marketing-rls.test.ts`

**Interfaces — Produces (Prisma names used by every later task):**
- enums `LeadSource`, `LeadStage`, `LeadLostReason`, `LeadGoal`, `LeadPreferredTime`, `LeadActivityKind` (values from Task 1); `PlanType` += `TRIAL`; `NotificationType` += `LEAD_NEW`, `LEAD_FOLLOW_UP_DUE`.
- `PlatformPlan.featureMarketing Boolean @default(false)`.
- `Gym.joinFormEnabled Boolean @default(false)`, `Gym.trialDays Int @default(3)`.
- `Member.prospect Boolean @default(false)` + `@@index([gymId, prospect])`.
- `NotificationPreference.leads Boolean @default(true)`.
- `model Lead { id, gymId, firstName, lastName @default(""), phoneEnc String, phoneBlindIndex String, email String?, source LeadSource, sourceDetail String?, referredByMemberId String?, goal LeadGoal?, preferredTime LeadPreferredTime?, interestedPlanId String?, noteEnc String?, assignedToStaffId String?, stage LeadStage @default(NEW), stageBeforeJoin LeadStage?, lostReason LeadLostReason?, lostNote String?, nextFollowUpAt DateTime? @db.Timestamptz(3), nextFollowUpNote String?, followUpNotifiedAt DateTime? @db.Timestamptz(3), marketingConsent Boolean @default(false), consentAt DateTime? @db.Timestamptz(3), memberId String?, trialMembershipId String?, trialVisitedAt DateTime?, joinedAt DateTime?, joinedInvoiceId String?, joinedAmountMinor Int?, createdVia String @default("STAFF") /* STAFF | JOIN_FORM */, newNotifiedAt DateTime?, createdById String?, createdAt, updatedAt }` with relations to Gym, Member (gymId+memberId), StaffMember (assigned), MembershipPlan (interested), Invoice (joined); indexes `[gymId, stage]`, `[gymId, phoneBlindIndex]`, `[gymId, memberId]`, `[gymId, nextFollowUpAt]`, `[gymId, createdAt]`; `@@unique([gymId, id])`.
- Partial unique indexes (raw SQL in migration): one open lead per phone `ON "Lead"("gymId","phoneBlindIndex") WHERE stage IN ('NEW','CONTACTED','TRIAL_BOOKED','TRIAL_VISITED')`; one open lead per member `ON "Lead"("gymId","memberId") WHERE "memberId" IS NOT NULL AND stage IN (…open…)`; one TRIAL plan per gym `ON "MembershipPlan"("gymId") WHERE type = 'TRIAL' AND "deletedAt" IS NULL`.
- `model LeadActivity { id, gymId, leadId, kind LeadActivityKind, automatic Boolean @default(false), staffId String?, body String?, data Json?, at DateTime @default(now()) @db.Timestamptz(3) }`, index `[gymId, leadId, at]`.
- CHECKs: `Gym."trialDays" BETWEEN 1 AND 14`; `Lead` stage LOST ⇔ lostReason not null; JOINED ⇒ joinedAt not null.
- RLS on `Lead`, `LeadActivity`: the same `tenant_read/insert/update/delete` loop + `forbid_gym_change` trigger as the biometric migration. `LeadActivity` is append-only: no tenant_update policy, delete only via lead delete (FK `ON DELETE CASCADE`).
- Device context (D5, Review Focus 2): `device_read ON "Lead" FOR SELECT`, `device_update ON "Lead" FOR UPDATE` (USING/CHECK gym + `app_is_current_device()`), `device_insert ON "LeadActivity" FOR INSERT WITH CHECK (… AND automatic AND "staffId" IS NULL)`.
- Public functions (SECURITY DEFINER, `SET search_path = "gym-admin-portal", pg_temp`, REVOKE FROM PUBLIC, GRANT to app role in 002_grants.sql):
  - `app_join_form_lookup(p_slug text) RETURNS TABLE (gym_id text, name text, logo_file_id text, brand_color text, timezone text, form_enabled boolean, gym_status text, sub_status text, trial_ends_at timestamptz, period_end timestamptz, feature boolean)` — same joins as `app_device_lookup`.
  - `app_join_form_submit(p_gym_id text, p_first text, p_last text, p_phone_enc text, p_phone_bi text, p_goal text, p_time text, p_consent boolean, p_source text, p_detail text) RETURNS text` — re-checks form enabled + feature; if an open lead with `p_phone_bi` exists inserts a `FORM_RESUBMITTED` activity and returns `'resubmitted'`; else inserts Lead (`createdVia='JOIN_FORM'`, stage NEW) + `CREATED` activity (automatic) and returns `'created'`; returns `'closed'` when the form/feature is off. Encryption happens in the app (it needs the keyring), the function only stores.

- [ ] **Step 1: Write failing tests** in `tests/integration/marketing-rls.test.ts` (style of `tests/integration/rls.test.ts`, `createTwoGyms`, `asApp`):
  - staff of gym B cannot read or update gym A's lead (0 rows / error);
  - a trainer of gym A **can** read via RLS (RLS is gym-level; permission checks are in services — assert read works so the service-level test in Task 4 is meaningful);
  - `LeadActivity` update is refused for staff (no policy);
  - in device context for a gym A device (`app.device_id` set as in `tests/integration/biometric.test.ts`) a Lead update and an automatic LeadActivity insert succeed; a non-automatic insert fails;
  - inserting a second open lead with the same `phoneBlindIndex` throws a unique violation; a second one after the first is LOST succeeds;
  - `app_join_form_lookup('gym-a')` returns the gym with `form_enabled=false`; `app_join_form_submit` returns `'closed'`; after enabling, `'created'`, then `'resubmitted'` for the same blind index.
- [ ] **Step 2:** `npm run db:reset:test && npx vitest run tests/integration/marketing-rls.test.ts` → FAIL.
- [ ] **Step 3:** Schema + migrations + grants + admin plan form + fixtures. Apply to dev with `npm run db:migrate` (no reseed).
- [ ] **Step 4:** Test → PASS; `npx vitest run tests/integration/rls.test.ts tests/integration/isolation-matrix.test.ts` still PASS (add `Lead`, `LeadActivity` to the isolation matrix's table list if it enumerates tables).
- [ ] **Step 5:** Report files changed.

### Task 3: Prospects stay out of member numbers

**Files:**
- Create: `src/server/services/members/prospects.ts` — `export const NOT_PROSPECT = { prospect: false } as const` and `NOT_PROSPECT_SQL` (`AND m.prospect = false` fragment as a `Prisma.sql`), plus `export const NOT_TRIAL_PLAN = { plan: { type: { not: "TRIAL" } } } as const`.
- Modify (apply the filters): `src/server/plan/limits.ts:32` and `src/server/notifications/index.ts:217` (member counts), `src/server/notifications/index.ts` (MEMBERSHIP_EXPIRING / PAYMENT_DUE generation: skip TRIAL memberships), `src/server/services/dashboard.ts` (all 6 member/membership queries), `src/server/services/reports.ts` (retention + revenue-by-plan: exclude prospects and TRIAL memberships), `src/server/services/members/list.ts` (default excludes prospects; new filter value `"trial"` shows only prospects), `src/server/services/membership-plans.ts` (plan lists, sell dialog and mobile plan list exclude `type TRIAL`; TRIAL plan cannot be edited or archived through it), `src/server/services/members/import.ts` (no change in behaviour, but import duplicate detection must still see prospects — leave unfiltered and add a comment), `src/server/services/staff-app.ts` member lists if they list members (exclude prospects by default).
- Modify UI: `src/app/g/[gymSlug]/members/page.tsx` — add "Trial visitors" to the status filter; prospect rows show a "Trial" badge.
- Test: `tests/integration/marketing-prospects.test.ts`

- [ ] **Step 1: Failing tests** — set up gym A with plan limit `maxMembers: 2`, one real member (Alice, active monthly), one prospect (`prospect: true`) with an active TRIAL membership on a TRIAL plan. Assert:
  - `countUsage(tx,"members")` = 1; creating one more real member succeeds (limit 2), a second fails with the limit message;
  - `dashboard(ctx).activeMembers` = 1;
  - `listMembers(ctx, {})` excludes the prospect; `listMembers(ctx, { status: "trial" })` returns only the prospect;
  - `listPlans(ctx)` / the sell-plan list do not include the TRIAL plan;
  - `generateGymNotifications` for a TRIAL membership ending tomorrow creates no MEMBERSHIP_EXPIRING;
  - reports retention for the month counts 1 member.
  (Use the real exported service names found in those files; if a name differs, use it and note it in the task report.)
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Apply filters.
- [ ] **Step 4:** Run this test + `tests/integration/members.test.ts tests/integration/reports-notifications-settings.test.ts tests/integration/billing.test.ts` → PASS.
- [ ] **Step 5:** Report.

### Task 4: Lead services (create, edit, assign, stages, follow-ups, history, delete, queries)

**Files:**
- Create: `src/server/services/marketing/leads.ts` (commands), `src/server/services/marketing/queries.ts` (reads), `src/server/services/marketing/shared.ts` (`assertMarketing(ctx)` — throws `ForbiddenError("Marketing isn't included in your plan.")` unless `ctx.plan?.features.marketing`; `addActivity(tx, ctx|null, leadId, kind, opts)`; `decryptLead`)
- Test: `tests/integration/marketing-leads.test.ts`

**Interfaces — Produces:**
- `createLead(ctx, input: LeadInput, meta): Promise<{ leadId: string; existing: boolean }>` — `leads.manage`. Open lead with same phone exists → add `NOTE` activity "Enquired again" and return `{ leadId: existing.id, existing: true }`. Exactly one non-deleted member with that phone blind index → set `memberId` + `MATCHED_MEMBER` activity (D12). Unassigned staff-created leads default to the creating staff member when they hold `leads.manage`. Consent → `consentAt = now`.
- `updateLead(ctx, input, meta)`; `assignLead(ctx, {leadId, staffId|null}, meta)` (front desk may only assign to themselves; `marketing.manage` may assign anyone); `moveStage(ctx, {leadId, stage}, meta)` (uses `canStaffMoveStage`; TRIAL_BOOKED only via `bookTrial` → refuse with "Use Book trial"); `markLost(ctx, {leadId, reason, note}, meta)` (clears follow-up); `reopenLead(ctx, {leadId}, meta)` → CONTACTED, fails if another open lead has the same phone; `setFollowUp(ctx, {leadId, dueAt, note}, meta)` (resets `followUpNotifiedAt`); `logActivity(ctx, {leadId, kind, body}, meta)` (WHATSAPP kind also returns `waUrl` = `https://wa.me/<digits>`); `linkMember(ctx, {leadId, memberId}, meta)` (staff choice when several match); `deleteLead(ctx, {leadId, deleteProspect: boolean}, meta)` — `marketing.manage`; deletes the prospect member only if `prospect` and the member has no invoices (D15).
- `leadBoard(ctx, filters: { q?: string; source?: LeadSource; staffId?: string }): Promise<Record<LeadStage, LeadCard[]>>` — LOST and JOINED columns limited to the last 30 days; `LeadCard = { id, name, source, sourceDetail, assignedTo: string|null, nextFollowUpAt, overdue: boolean, autoLabel: string|null, stage }`. Search by name (ILIKE) or phone (blind index of the query when it parses as a phone).
- `leadList(ctx, filters & { stage?: LeadStage; page?: number })` (25/page) and `getLead(ctx, leadId)` → details + decrypted phone + activities (newest first) + `matchingMembers` (when several share the phone).
- `marketingOverview(ctx, { days: 7 | 30 | 90 })` → `{ leads, trialVisits, joined, revenueMinor | null (null without dashboard.financials), bySource: Array<{source, leads, trials, joined, conversion, revenueMinor|null}>, followUps: Array<{leadId,name,note,dueAt,overdue,assignedTo}>, autoFeed: Array<{leadId,name,kind,at,body}> }` — counts by `createdAt` in the period; trials by `trialVisitedAt`; joined/revenue by `joinedAt`.
- `leadsCsv(ctx, { from, to })` → string (`reports.export` + marketing): columns `Created, Name, Phone, Source, Source detail, Stage, Assigned to, Trial visited, Joined, Amount`.

- [ ] **Step 1: Failing tests** (gym A, owner, desk, a trainer; plan with marketing on; gym B):
  - desk creates a lead → stage NEW, assigned to desk, CREATED activity, audit row; phone stored encrypted (column ≠ raw);
  - creating again with `"+91 98765 43210"` vs `"9876543210"` returns `existing: true` (same normalisation);
  - lead whose phone equals Alice's → `memberId` = Alice + MATCHED_MEMBER; two members sharing a phone → no link and `getLead().matchingMembers.length === 2`;
  - trainer → `ForbiddenError` on `createLead` and `leadBoard`; plan without `featureMarketing` → `ForbiddenError` for owner;
  - `moveStage` to JOINED refused; to TRIAL_BOOKED refused; NEW→CONTACTED ok with STAGE_CHANGED activity;
  - `markLost` then `reopenLead` → CONTACTED; reopen refused when a new open lead with the same phone exists;
  - desk `assignLead` to owner refused; owner can;
  - overview for 30 days with fixture leads returns the right per-source counts and `revenueMinor: null` for desk;
  - `deleteLead` by desk refused; by owner removes lead + activities.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** PASS. **Step 5:** Report.

### Task 5: Book a trial (prospect member + trial membership)

**Files:**
- Create: `src/server/services/marketing/trial.ts`
- Test: `tests/integration/marketing-trial.test.ts`

**Interfaces — Produces:**
- `ensureTrialPlan(tx, gymId): Promise<string>` — finds or creates the gym's TRIAL plan (`name "Free trial"`, `type TRIAL`, `priceMinor 0`, `durationDays` = gym.trialDays, `isActive false` so no sale list shows it even without Task 3's filter).
- `bookTrial(ctx, { leadId, startDate, memberId?, managerOverride }, meta): Promise<{ memberId: string; membershipId: string; endDate: DateString }>` — `leads.manage`:
  1. lead must be open; if `lead.memberId` set use it; else if `memberId` given (from matchingMembers) use it; else if exactly one member matches phone use it; else create a Member (`prospect: true`, next `memberNumber` via the same helper `createMember` uses, `checkInCode` via the same generator, phone/email copied, encrypted) **without** `assertWithinLimit` (D4).
  2. refuse "Already a member — sell a membership instead." when the member has an ACTIVE/FROZEN or upcoming non-trial membership;
  3. refuse "This person has had a free trial." when any TRIAL membership exists for that member, or any other lead with the same phone has `trialMembershipId` — unless `managerOverride` and `hasPermission(ctx,"marketing.manage")`;
  4. refuse ex-members (any past non-trial membership) unless `managerOverride` with marketing.manage;
  5. create Membership (TRIAL plan, startDate .. startDate + trialDays − 1, priceMinor 0) — no invoice;
  6. lead → TRIAL_BOOKED, `memberId`, `trialMembershipId`, follow-up "Trial on <date>" at startDate 10:00 gym time; TRIAL_BOOKED activity; audit `lead.trial_booked`.
- `updateMarketingSettings(ctx, { joinFormEnabled, trialDays }, meta)` (`marketing.manage`, `settings` audit) also updates the TRIAL plan's `durationDays`.

- [ ] **Step 1: Failing tests:** new phone → prospect member created even when the gym is at its member limit; membership dates `today..today+2` for trialDays 3; no invoice rows; `checkInMember` for that member → ALLOWED; booking a trial for Alice (active monthly) → ValidationError "Already a member…"; second trial for same phone → refused; with owner + override → allowed; desk + override → refused; `trialDays` 5 changes the TRIAL plan duration.
- [ ] **Step 2–4:** FAIL → implement → PASS (plus `tests/integration/biometric.test.ts` still PASS). **Step 5:** Report.

### Task 6: Automatic tracking hooks (check-in, punch, sale, void, member create/edit)

**Files:**
- Create: `src/server/services/marketing/tracking.ts`
- Modify: `src/server/services/checkin.ts` (after `checkIn.create` when `decision.result === "ALLOWED"` and not duplicate), `src/server/services/biometric/punches.ts` (`checkInFromPunch` after create when ALLOWED), `src/server/services/billing/sell.ts` (before membership create: if `member.prospect`, `assertWithinLimit(ctx, tx, "members")` counting this member; after invoice create: `onMembershipSold`), `src/server/services/billing/payments.ts` (`voidInvoice`: call `onInvoiceVoided`), `src/server/services/members/commands.ts` (after create/update with a phone: `linkLeadByPhone`)
- Test: `tests/integration/marketing-tracking.test.ts`

**Interfaces — Produces:**
- `onCheckIn(tx: Tx, gymId: string, memberId: string, info: { method: CheckInMethod; at: Date; locationName?: string }): Promise<void>` — finds the open lead for the member; `stageAfterTrialVisit` → update stage, `trialVisitedAt` (first only), TRIAL_VISIT activity automatic, body e.g. "Checked in by fingerprint at 7:12 am" (method label: BIOMETRIC "fingerprint", QR "QR code", MEMBER_ID "member number", NAME_SEARCH "front desk"; time in gym timezone). Must use only columns readable under device policies (no staff joins). No-op when no open lead or stage not eligible. Hooks run regardless of `featureMarketing` (D18).
- `onMembershipSold(tx, ctx, { memberId, invoiceId, totalMinor, planType }): Promise<void>` — skip TRIAL; open lead for member → `stageBeforeJoin = stage`, JOINED, `joinedAt`, `joinedInvoiceId`, `joinedAmountMinor`, clear follow-up, JOINED activity automatic ("3-month plan, ₹8,000"); member `prospect = false` (always when a non-trial plan is sold, lead or not).
- `onInvoiceVoided(tx, ctx, invoiceId)` — lead with `joinedInvoiceId = invoiceId` → stage `stageBeforeJoin ?? "TRIAL_VISITED"`, clear join fields, JOIN_REVERSED activity; member `prospect = true` only if no remaining non-cancelled non-trial membership.
- `linkLeadByPhone(tx, ctx, memberId, phoneBlindIndex)` — open lead with that index and `memberId` null → link + MATCHED_MEMBER (automatic). Skips when several members share the index.

- [ ] **Step 1: Failing tests:**
  - desk check-in (QR) of a trial-booked prospect → lead TRIAL_VISITED, activity automatic with "QR code";
  - `checkInFromPunch` in **device context** (reuse the device setup from `tests/integration/biometric.test.ts`) → TRIAL_VISITED with "fingerprint"; punch still recorded (`DevicePunch.outcome = CHECKED_IN`);
  - duplicate scan within 2 min → one TRIAL_VISIT activity;
  - check-in of Alice (no lead) → no error, no lead rows;
  - `sellMembership` monthly to the prospect → lead JOINED with amount = invoice total, `prospect` false, `countUsage` +1;
  - with the gym at `maxMembers`, selling to the prospect → limit ValidationError and **no** new Membership/Invoice rows (count before/after);
  - `voidInvoice` on the joining invoice → lead back to TRIAL_VISITED, `joinedAmountMinor` null, member prospect again;
  - `createMember` with a phone matching an open unlinked lead → lead linked, then selling → JOINED;
  - a LOST lead's member checking in → lead unchanged.
- [ ] **Step 2–4:** FAIL → implement → PASS; also run `tests/integration/billing.test.ts tests/integration/biometric.test.ts tests/integration/members.test.ts`. **Step 5:** Report.

### Task 7: Alerts and jobs (new lead, follow-up due, missed trial, trial ended)

**Files:**
- Modify: `src/server/notifications/index.ts` — new `generateLeadAlerts(tx, gymId)` called from `generateGymNotifications`; `src/server/services/app-inbox.ts` (preference `leads` shown to staff with `leads.view`); `packages/shared/src/domain/notifications.ts` (already has text from Task 1)
- Test: `tests/integration/marketing-alerts.test.ts`

**Behaviour (D7, D15–D17):**
- Leads with `newNotifiedAt` null → `LEAD_NEW` to the assigned staff member's user, or to all OWNER/MANAGER staff when unassigned; set `newNotifiedAt`. Staff-created leads assigned to their creator are marked notified at creation (no self-alert) — set in `createLead`.
- Open leads with `nextFollowUpAt <= now` and `followUpNotifiedAt` null → `LEAD_FOLLOW_UP_DUE` to assignee (or owners/managers); set `followUpNotifiedAt`.
- TRIAL_BOOKED leads whose trial membership has ended with no `trialVisitedAt` → follow-up "Missed trial" due now + TRIAL_ENDED activity (once: only when follow-up note differs).
- TRIAL_VISITED leads whose trial membership ended → follow-up "Trial ended — ask about joining" (once).
- Push respects preference `leads`; inbox entries always created; `entityType "Lead"`, `entityId` = lead id; link target `/g/{slug}/marketing/leads/{id}`.

- [ ] **Step 1: Failing tests:** unassigned form lead → both owner and (if present) manager get LEAD_NEW, desk does not; running twice creates no duplicates; follow-up due → assignee gets one alert; missed trial → follow-up set + TRIAL_ENDED activity once; push row not queued when the recipient's `leads` preference is false.
- [ ] **Step 2–4:** FAIL → implement → PASS (+ `tests/integration/mobile-notifications.test.ts`). **Step 5:** Report.

### Task 8: Public join page

**Files:**
- Create: `src/server/services/marketing/join-form.ts`, `src/app/join/[gymSlug]/page.tsx`, `src/app/join/[gymSlug]/join-form.tsx` (client), `src/app/join/[gymSlug]/actions.ts`
- Modify: `src/proxy.ts` matcher/public paths (allow `/join/*` unauthenticated, as `/iclock` is), `src/server/security/rate-limit.ts` (`RATE_LIMITS.joinFormIp = { name: "join-form-ip", limit: 5, windowSeconds: 3600 }`, `joinFormPhone = { name: "join-form-phone", limit: 3, windowSeconds: 86400 }`)
- Test: `tests/integration/marketing-join-form.test.ts`, extend `tests/e2e` in Task 9.

**Interfaces — Produces:**
- `joinFormGym(slug: string): Promise<null | { gymId, name, logoUrl: string|null, brandColor: string|null, open: boolean }>` — `open` = form enabled && feature && `computeSubscriptionAccess(...)` allows (same as devices).
- `submitJoinForm(slug: string, input: JoinFormInput, meta: RequestMeta): Promise<"ok">` — always resolves `"ok"` for honeypot/closed/resubmitted so bots learn nothing; throws `RateLimitError` only for rate limits; source = `sourceFromParam(input.src) ?? "WEBSITE_FORM"`, detail = `input.c`; encrypts phone (`encryptField` with `{ gymId, model: "Lead", field: "phone", recordId }` — pick the record id in the app and pass it to the function; add `p_id text` as the first function parameter if the encryption context needs it).
- Page: gym name/logo/brand colour, heading "Book your free trial", fields name, mobile, goal, best time, consent checkbox **unticked**, hidden `website` input (`tabIndex={-1}`, `autoComplete="off"`, visually hidden), submit "Book my free trial"; success state "Thanks! We'll message you soon."; closed state "Online sign-up isn't open right now. Please call or visit the gym." Works at 360px width. `?src=` and `?c=` passed through hidden inputs.

- [ ] **Step 1: Failing tests:** closed form → "ok" and no lead; enabled → lead created with source WEBSITE_FORM, `createdVia JOIN_FORM`, consent recorded only when ticked; `src=ig&c=newyear` → INSTAGRAM / "newyear"; honeypot filled → "ok", no lead; 6th submit from one IP within an hour → RateLimitError; same phone twice → one lead + FORM_RESUBMITTED activity; plan without feature → no lead; suspended gym → no lead.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Report.

### Task 9: Portal pages, nav, settings, QR poster, CSV, browser test

**Files:**
- Read first: `node_modules/next/dist/docs/` (routing, server actions, params as Promise as used in existing pages).
- Modify: `src/components/layout/nav-config.ts` (`{ label: "Marketing", path: "marketing", icon: "marketing", permission: "leads.view" }` after "Personal training"; add `"marketing"` icon mapping in the nav component using lucide `Megaphone`), nav filtering must also hide it when `!ctx.plan?.features.marketing` (follow how plan-gated items are hidden today; if none are, add an optional `feature?: FeatureKey` to `NavItem`).
- Create under `src/app/g/[gymSlug]/marketing/`: `page.tsx` (Overview), `leads/page.tsx` (board; `?view=list` list), `leads/[leadId]/page.tsx` (details), `forms/page.tsx` (join page settings + link builder + QR poster), `poster/page.tsx` (print-friendly A4 poster: gym name, "Book your free trial", QR, URL), `actions.ts` (one `gymAction` per service command with the permissions above), `marketing-shared.tsx` (`MarketingTabs` — Overview, Leads, Lead forms; Ads/Automations tabs are not shown in part 1), `lead-forms.tsx` (client dialogs: Add lead, Edit, Follow-up, Log call/note, WhatsApp, Book trial with member picker + override checkbox for managers, Mark lost, Reopen, Delete with "also delete trial visitor" checkbox), `board.tsx` (client; drag between columns with native HTML5 drag-and-drop calling `moveStageAction`; disallowed drops show a toast with the server message; each card is also a link so keyboard users open details and use the Stage menu there).
- QR: use the `qrcode` package if already a dependency (`grep '"qrcode"' package.json`); otherwise add `qrcode@1.5.4` + `@types/qrcode`.
- Reports CSV: add "Leads" export link on `src/app/g/[gymSlug]/reports/page.tsx` hitting a route handler `src/app/g/[gymSlug]/marketing/export/route.ts` (`reports.export` + marketing).
- Lead details "Sell membership" links to the existing sell flow for `lead.memberId` (member page with the sell dialog open — use the existing query param if one exists; otherwise link to the member page).
- Test: `tests/e2e/marketing.spec.ts`

Screens follow the reviewed canvas (overview stat tiles, source table, follow-ups, auto feed; six-column board with source chips, overdue in red, blue "Auto ·" labels; details with stage bar and history where automatic entries are blue). Use existing components (`PageHeader`, `StatTile`, `Card`, `Table`, `Badge`, dialogs from `pt-forms.tsx` as the pattern). No ad spend tiles.

- [ ] **Step 1: Failing e2e** `tests/e2e/marketing.spec.ts` (helpers from `tests/e2e/helpers.ts`): owner enables the join form on Lead forms → opens `/join/gym-a` in a new context → submits → sees thanks; desk opens Marketing → Leads → sees the lead in New → opens it → Book trial (today) → goes to Check-in, checks the member in by name → back on the lead: stage "Trial visited" and a blue history entry → Sell membership (monthly, cash) → lead shows "Joined" and the amount; Overview shows 1 lead, 1 trial visit, 1 joined. Trainer: no Marketing nav item; `/g/gym-a/marketing` shows Access denied.
- [ ] **Step 2:** `npx playwright test tests/e2e/marketing.spec.ts` → FAIL.
- [ ] **Step 3:** Build pages.
- [ ] **Step 4:** e2e PASS; `npm run typecheck && npm run lint` clean.
- [ ] **Step 5:** Report.

### Task 10: Docs and full verification

**Files:** Modify `README.md` (feature list + `/join` public path + plan flag), `docs/MARKETING.md` (mark part 1 built with date), `featres.md` (add Marketing under Owner/Manager/Front desk).

- [ ] **Step 1:** `npm run db:migrate` (dev, no seed) → applied.
- [ ] **Step 2:** `npm run typecheck && npm run lint && npm test` → all pass.
- [ ] **Step 3:** `npm run build` → success.
- [ ] **Step 4:** Full browser suite in the background: `npx playwright test` → all pass (≈10 min).
- [ ] **Step 5:** Report results and how to try it (enable `featureMarketing` on the gym's platform plan in /admin/plans, then Marketing → Lead forms).

# Online plan payments (member app roadmap part 3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Members buy or renew a membership plan in the app and pay through the gym's own Razorpay account. Owners connect keys, switch online payment on and tick which plans sell online. Each paid purchase becomes a membership, an invoice and a payment exactly once.

**Architecture:**
- **Pure rules.** In `packages/shared/src/domain/online-pay.ts`.
- **Server.** A small Razorpay REST client plus signature helpers in `src/server/razorpay/`. Services live in `src/server/services/online-pay/`: settings, purchases, completion, links and notifications.
- **Who does the writing.** Members and Razorpay can't write memberships, invoices or payments under RLS. Purchase work therefore runs in the gym's **owner staff context** (`onlinePayContext(gymId)`). The context is resolved through a SECURITY DEFINER lookup, only after the caller is verified:
  - members, by their app token;
  - the payment page, by a signed link plus Razorpay's checkout signature;
  - Razorpay's webhook, by an HMAC.
- **Shared sale core.** The desk sale's core is pulled out of `sellMembership` into `recordMembershipSale` so both paths share it.

**Tech Stack:** Next.js 16 (read `node_modules/next/dist/docs/` before writing pages and routes), Prisma 7, PostgreSQL RLS, zod (packages/shared), vitest (unit and integration), Playwright, Expo Router with React Query, `expo-web-browser` and jest-expo (mobile). Razorpay REST v1 (`https://api.razorpay.com/v1`, Basic auth `keyId:keySecret`), with no SDK.

**Spec:** `docs/superpowers/specs/2026-12-23-online-plan-payments-design.md`; numbered points 1–9 below refer to its "Settled after the builder check" list. Patterns to copy:
- plan flag: `featureShop`;
- encrypted secrets: `src/server/services/marketing/meta/tokens.ts`;
- staff alerts: `waAlert` in `src/server/services/whatsapp/shared.ts`;
- member alert: `src/server/services/shop/notify.ts`;
- signed links: `src/server/mobile/files.ts`;
- webhook route: `src/app/api/meta/webhook/route.ts`;
- mobile routes: `src/app/api/mobile/v1/member/shop/orders/route.ts`;
- SECURITY DEFINER functions: the `app_meta_*` functions.

## Global Constraints

- **Workflow**
  - Migrations run via `npm run db:migrate`; grants live in `prisma/sql/002_grants.sql` (`npm run db:grants`).
  - **Never run `db:seed` on the dev DB.**
  - A new enum value is added in its own migration, before any migration or code uses it.
  - Run tests from `C:/superkalai/crm-admin-portal` (uppercase C).
  - Don't run integration tests while Playwright runs.
  - Commits on `feat/online-plan-payments` per task are fine. Merging to main, pushing and deploying need the user's go-ahead.
- **Secrets**
  - Key Secret and webhook secret are only ever stored as `encryptField` ciphertext, with context `{ gymId, model: "OnlinePaymentSettings", field, recordId: gymId }`.
  - They never appear in audit rows, logs, API responses or page props.
  - The page shows `keyId` and `"••••" + last 4 of the secret` only.
- **Inputs**
  - Key id pattern: `/^rzp_(test|live)_[A-Za-z0-9]{6,40}$/`. `rzp_test_…` means test mode.
  - Secrets: 8–100 characters, trimmed.
- **Limits:** `ONLINE_PAY_LIMITS = { reuseMinutes: 30, expireHours: 24, minTotalMinor: 100, linkTtlSeconds: 1800, keyRetireHours: 24 }`.
- **Who can sell online**
  - INR gyms only.
  - A plan can be ticked "Sell online" only when it is not TRIAL, is active, and its total including tax is ≥ 100 paise.
  - The switch "Members can pay online" can be on only when keys are saved, the gym is INR, and at least one plan is ticked.
- **Statuses:** `CREATED | PAID | FAILED | EXPIRED`.
  - A payment found for FAILED or EXPIRED still completes it (money wins).
  - PAID is final.
- **Completion**
  - Exactly once (purchase row locked `FOR UPDATE`).
  - Uses the price snapshot.
  - Ignores plan active, sell-online and switch state, and gym read-only.
  - A start date that now overlaps moves to the day after the latest ACTIVE or FROZEN membership.
  - A failure leaves the purchase `CREATED` with `applyError` set and sends a staff alert.
- **Payment row:** `method: ONLINE`, `reference: <razorpay payment id>`, `recordedById: null`; `isTest` on membership, invoice and payment when test mode.
- **Labels**
  - Method label: "Online (Razorpay)". Recorded-by label: "Member (online)". Badge: "Test".
  - Permission: `payments.online.manage` (OWNER only). Plan flag: `featureOnlinePayments` (label "Online payments", default false). Online purchases tab: `payments.record`.
- **Member copy**
  - Sheet title "Renew your plan" (has plan) or "Choose a plan" (no plan).
  - Plan row: "<name> · ₹<total> · starts <D Mon>".
  - Test line: "Test mode: no real money is taken".
  - Button "Pay ₹<total>"; link "Pay at the desk instead".
  - Results: "Paid. Your <plan> plan starts <D Mon>", "Payment not finished", "Try again", "Checking your payment…", "We'll let you know when it's confirmed".
- **Notifications**
  - Member: `ONLINE_PAYMENT_RECEIVED`, title `Payment received`, body `Your <plan> plan starts <D Mon>.`
  - Staff (OWNER, MANAGER, FRONT_DESK): `ONLINE_PAYMENT_ATTENTION` with these texts:
    - renewed: title `<member> renewed online`, body `<plan>, ₹<total>`;
    - not applied: title `Online payment not applied`, body `<member> paid ₹<total>. Open Online purchases to apply it.`;
    - paid twice: title `Paid twice online`, body `<member> paid for two plans. Refund one in Razorpay if needed.`;
    - after expiry: title `Late online payment`, body `<member>'s payment arrived after the order expired. It was applied.`

## Review Focus

1. The page reply and the webhook arrive at the same moment for one payment → one membership, one invoice, one payment. → Task 5 test `concurrent completions apply once`.
2. A forged webhook, a webhook signed with gym A's secret but posted to gym B's URL, a wrong amount or currency, or an order id from another gym → 401 or ignored, nothing written. → Task 6 tests `rejects bad signature`, `ignores other gym's order`; Task 5 test `amount mismatch is not applied`.
3. Keys replaced while a purchase is open, then that purchase is paid → verified with the previous key set and applied. → Task 5 test `completes with previous keys after replace`.
4. Member A polls member B's purchase; a pay link with a changed purchase id, gym or expiry → not found or refused. → Task 6 test `pay link tamper`, Task 7 test `other member's purchase is 404`.
5. The desk sold an overlapping plan after Pay, or the owner unticked the plan or turned the switch off → still applied: start shifted, snapshot price. → Task 5 tests `overlap shifts start`, `plan unticked still applies`.

---

### Task 1: Shared rules, validation and copy

**Files:**
- Create: `packages/shared/src/domain/online-pay.ts`, `packages/shared/src/validation/online-pay.ts`
- Modify: `packages/shared/src/validation/plans.ts` (or wherever the membership plan schema lives; add `sellOnline: z.boolean().default(false)`), `packages/shared/src/domain/notifications.ts` (two kinds, text helpers, `preferenceFor` and `pushText` like the shop kinds)
- Test: `tests/unit/online-pay-domain.test.ts`

**Interfaces — Produces:**
- `ONLINE_PAY_LIMITS` (Global Constraints)
- `PURCHASE_STATUSES = ["CREATED","PAID","FAILED","EXPIRED"] as const`, `type PurchaseStatus`
- `isTestKey(keyId: string): boolean`
- `KEY_ID_PATTERN`
- `sellOnlineProblem(plan: { type: string; isActive: boolean; priceMinor: number }, taxRateBps: number, currency: string): null | "trial" | "inactive" | "too_small" | "currency"`, with problem texts:
  - "Trial plans can't be sold online"
  - "Turn the plan on first"
  - "Online payment needs a total of at least ₹1"
  - "Online payment works for gyms that charge in rupees (INR)"
- `switchProblem(s: { connected: boolean; currency: string; sellablePlans: number }): null | "keys" | "currency" | "plans"`, with problem texts:
  - "Save your Razorpay keys first"
  - "Online payment works for gyms that charge in rupees (INR)"
  - "Tick "Sell online" on at least one plan"
- `formatStartDay(date: DateString): string` → `"15 Jan"`
- `paidMessage(planName: string, start: DateString)` → `"Paid. Your 6 Months plan starts 15 Jan"`
- Validation:
  - `razorpayKeysSchema { keyId, keySecret, webhookSecret }`
  - `onlinePaySwitchSchema { enabled: boolean }`
  - `startPurchaseSchema { planId: string }`
  - `purchaseIdSchema { purchaseId }`
- Notifications:
  - `onlinePaymentReceivedText(plan, start)`
  - `onlinePayAttentionText(reason: "renewed"|"not_applied"|"paid_twice"|"late", vars: { member: string; plan: string; total: string })`

- [ ] **Step 1: Failing tests**
  - `isTestKey("rzp_test_abc123")` is true; `isTestKey("rzp_live_abc123")` is false.
  - The pattern rejects `"rzp_x_1"` and `"key"`.
  - Every `sellOnlineProblem` branch, including total 99 → "too_small" at 0% tax. At 18% tax, 85 paise gives total 100 → null; use `priceMembershipSale` math, total = price + tax.
  - `switchProblem` order: keys, then currency, then plans.
  - `formatStartDay("2027-01-15") === "15 Jan"`.
  - `paidMessage("6 Months","2027-01-15") === "Paid. Your 6 Months plan starts 15 Jan"`.
  - The schema trims secrets and rejects a 7-character secret.
- [ ] **Step 2: Run** `npx vitest run tests/unit/online-pay-domain.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement.** Export the files the same way `shop.ts` is exported.
- [ ] **Step 4: Run** the test and `npx tsc --noEmit -p .`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(payments): online payment rules and validation`.

### Task 2: Database, RLS, flag, permission and the owner lookup

**Files:**
- Create:
  - `prisma/migrations/20261223100000_online_pay_enums/migration.sql`: `PaymentMethod.ONLINE`, `NotificationType.ONLINE_PAYMENT_RECEIVED`, `ONLINE_PAYMENT_ATTENTION`, new enum `OnlinePurchaseStatus`.
  - `prisma/migrations/20261223100100_online_plan_payments/migration.sql`
- Modify:
  - `prisma/schema.prisma`
  - `prisma/sql/002_grants.sql`
  - `packages/shared/src/domain/permissions.ts`, `packages/shared/src/domain/plan-limits.ts`
  - `src/server/tenant/types.ts`, `src/server/tenant/resolve.ts` (`features.onlinePayments`)
  - `src/server/services/platform-plans.ts`, `src/app/admin/plans/page.tsx`, `src/app/admin/plans/plan-form.tsx`, `packages/shared/src/validation/platform.ts`
  - `packages/shared/src/api/schemas.ts` (notification enum)
  - `src/app/g/[gymSlug]/notifications/page.tsx` (icons)
  - `tests/support/fixtures.ts` and `tests/integration/platform.test.ts` (`featureOnlinePayments: true`)
- Test: `tests/integration/online-pay-rls.test.ts`

**Interfaces — Produces (Prisma):**
- `OnlinePaymentSettings`
  - Fields: `{ id, gymId @unique, enabled Bool @default(false), keyId String, keySecretEnc String, webhookSecretEnc String, testMode Bool, prevKeyId String?, prevKeySecretEnc String?, prevWebhookSecretEnc String?, prevRetireAt DateTime?, lastWebhookAt DateTime?, updatedById String?, createdAt, updatedAt }`
  - Disconnect deletes the row; key retention for open purchases is done by Task 4 before deleting.
- `OnlinePlanPurchase`
  - Fields: `{ id, gymId, memberId, planId, planName String, subtotalMinor, taxMinor, totalMinor, currency, startDate Date, keyId String, orderId String, paymentId String?, status OnlinePurchaseStatus @default(CREATED), testMode Bool, applyError String?, failureReason String?, membershipId String?, invoiceId String?, paymentRecordId String?, paidAt DateTime?, createdAt, updatedAt }`
  - Constraints: `@@unique([gymId,id])`, `@@unique([gymId,orderId])`, `@@index([gymId,memberId,status,createdAt])`, `@@index([gymId,status,createdAt])`
  - Composite FKs to Member and MembershipPlan, like Invoice.
- Other columns:
  - `MembershipPlan.sellOnline Bool @default(false)`
  - `Payment.recordedById String?`, plus CHECK `"recordedById" IS NOT NULL OR method = 'ONLINE'`
  - `Payment.isTest`, `Invoice.isTest`, `Membership.isTest`: Bool @default(false)
  - `PlatformPlan.featureOnlinePayments Bool @default(false)`
- RLS: standard tenant block (ENABLE + FORCE, `tenant_read/insert/update/delete`, gym-immutable trigger) for both tables. No member policies: members reach purchases only through the owner context with an explicit `memberId` filter.
- SECURITY DEFINER `app_online_pay_owner(p_gym text) RETURNS TABLE(user_id text, name text, email text)`:
  - returns the earliest-created ACTIVE OWNER staff user of that gym, only when an `OnlinePaymentSettings` row exists for it;
  - `SET search_path` pinned; `REVOKE ALL FROM PUBLIC`; EXECUTE granted to the app role.
- Permission `payments.online.manage` for OWNER only. `FeatureKey` gains `"onlinePayments"`, label "Online payments".

- [ ] **Step 1: Failing tests** in `tests/integration/online-pay-rls.test.ts` (`createTwoGyms`):
  - Gym B's owner can't read gym A's settings or purchases.
  - A member token context reads neither table.
  - `app_online_pay_owner(gymA)` returns null without settings, and the owner's user id with settings. It ignores a REMOVED owner and returns nothing for an unknown id.
  - Inserting a CASH payment with `recordedById: null` fails the CHECK; ONLINE with null succeeds.
  - `can("OWNER","payments.online.manage")` is true; `can("MANAGER", …)` is false.
  - The isolation matrix stays green.
- [ ] **Step 2: Run** `npx vitest run tests/integration/online-pay-rls.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Write the schema and both migrations, then run `npm run db:migrate`, `npm run db:grants` and `npx prisma generate`. Wire the flag and permission. Every `payment.recordedBy` read in the codebase must now handle null (grep `recordedBy`).
- [ ] **Step 4: Run** `npx vitest run tests/integration/online-pay-rls.test.ts tests/integration/isolation-matrix.test.ts tests/unit` and `npx tsc --noEmit -p .`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(payments): online payment tables, flag and permission`.

### Task 3: Razorpay client, signatures, pay links and the owner context

**Files:**
- Create: `src/server/razorpay/client.ts`, `src/server/razorpay/signature.ts`, `src/server/services/online-pay/link.ts`, `src/server/services/online-pay/context.ts`
- Test: `tests/unit/razorpay-signature.test.ts`, `tests/integration/online-pay-context.test.ts`

**Interfaces — Produces:**
- `type RazorpayKeys = { keyId: string; keySecret: string }`
- `type RzpPayment = { id: string; amount: number; currency: string; status: "created"|"authorized"|"captured"|"refunded"|"failed"; order_id: string; error_description?: string|null }`
- `interface RazorpayApi { verifyKeys(): Promise<void>; createOrder(o: { amount: number; currency: "INR"; receipt: string; notes: Record<string,string> }): Promise<{ id: string; amount: number; currency: string }>; orderPayments(orderId: string): Promise<RzpPayment[]>; capture(paymentId: string, amount: number, currency: string): Promise<RzpPayment> }`
- `razorpay(keys: RazorpayKeys): RazorpayApi`
  - `fetch` with a 10 s `AbortSignal.timeout`.
  - `verifyKeys` = `GET /orders?count=1`.
  - Orders are created with `payment_capture: true`.
  - Errors: `RazorpayError { status, message }`, with friendly messages. 401 → "Razorpay didn't accept these keys. Check the Key ID and Key Secret."; network → "Couldn't reach Razorpay. Try again."
  - Tests replace it with `vi.mock("@/server/razorpay/client")`.
- `checkoutSignatureOk(orderId, paymentId, signature, keySecret): boolean`: HMAC-SHA256 hex of `${orderId}|${paymentId}`, timing-safe.
- `webhookSignatureOk(rawBody, signature, webhookSecret): boolean`: HMAC-SHA256 hex of the raw body.
- `payLinkPath(purchaseId, gymId, memberId, now?)` → `/pay/<id>?g=&m=&e=&s=`, signed with `mobileKey("pay-link")`, TTL `linkTtlSeconds`.
- `verifyPayLink(purchaseId, params, now?)` → `{ gymId, memberId } | null`. Same shape as `files.ts`.
- `onlinePayContext(gymId: string): Promise<TenantContext | null>`: calls `app_online_pay_owner` via `withAnonymous`, then `resolveTenantByGymId(owner, gymId)`.

- [ ] **Step 1: Failing tests**
  - Signatures: the right HMAC passes; a changed payment id, a changed body, a different secret and an odd-length signature each fail without throwing.
  - Pay link: round-trips. A changed purchase id, gym, member or expiry → null. Expired → null. Expiry further ahead than TTL + 60 s → null.
  - Context: gym with settings → a context with role OWNER and the owner's staffId. Gym without settings → null.
- [ ] **Step 2: Run** `npx vitest run tests/unit/razorpay-signature.test.ts tests/integration/online-pay-context.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(payments): Razorpay client, signatures and pay links`.

### Task 4: Owner settings, plan tick and web pages

**Files:**
- Create:
  - `src/server/services/online-pay/settings.ts`
  - `src/app/g/[gymSlug]/settings/online-payments-tab.tsx`
  - `src/app/g/[gymSlug]/settings/online-payments-forms.tsx`
- Modify:
  - `src/app/g/[gymSlug]/settings/page.tsx`: tab `{ key: "online-payments", label: "Online payments" }`, shown when `hasPermission(ctx,"payments.online.manage")`. Owners have `settings.manage` already.
  - `src/app/g/[gymSlug]/settings/actions.ts`
  - The membership plan service and save action: `sellOnline`, refused with `sellOnlineProblem` text, field error on `sellOnline`.
  - `src/app/g/[gymSlug]/plans/plan-dialog.tsx`: checkbox "Sell online", with hint "Members can buy this plan in the app".
  - `src/app/g/[gymSlug]/plans/page.tsx`: "Online" badge.
- Test: `tests/integration/online-pay-settings.test.ts`

**Interfaces — Produces:**
- `onlinePayAvailable(ctx): boolean`: `ctx.plan?.features.onlinePayments`.
- `getOnlinePaySettings(ctx)` returns `{ featureOn, currencyOk, connected, keyId, secretLast4, testMode, enabled, lastWebhookAt, webhookUrl, sellablePlans, problem: ReturnType<typeof switchProblem> }`.
  - `webhookUrl = ${APP_URL}/api/razorpay/webhook/${gymId}`.
- `saveRazorpayKeys(ctx, input, meta)`
  - Calls `razorpay(keys).verifyKeys()` first.
  - If a key set already exists with a different keyId, it is copied to the `prev*` columns with `prevRetireAt = now + keyRetireHours`. The retire time is extended while CREATED purchases on that keyId are younger than `expireHours`.
  - Sets `testMode = isTestKey`.
  - Audit `online_pay.keys_saved { keyId, testMode }`.
- `disconnectRazorpay(ctx, meta)`
  - Sets `enabled=false`.
  - If CREATED purchases younger than `expireHours` exist, it keeps the row with `enabled=false`, moves the keys to `prev*` and blanks the current ones (`keyId=""`). Otherwise it deletes the row.
  - Audit.
- `setOnlinePayEnabled(ctx, enabled, meta)`: refused with the `switchProblem` text when turning on.
- All three: `assertCan(ctx,"payments.online.manage")`, `assertWritable`, refused when the feature is off (`FeatureNotInPlanError`).
- Page states and copy:
  - Not in plan → upgrade note.
  - Not INR → currency text.
  - Key form with fields "Key ID", "Key Secret", "Webhook secret", and steps:
    1. Razorpay Dashboard → Account & Settings → API keys → Generate key.
    2. Dashboard → Webhooks → Add: URL (copy button), secret, events `payment.captured`, `order.paid`, `payment.failed`.
    3. "Razorpay's fees are charged to your account; Razorpay settles payments to your bank."
  - Connected card: key id, `••••1a2b`, Test or Live badge, Replace keys, Disconnect (confirm dialog).
  - Warning "We haven't received a webhook from Razorpay yet" until `lastWebhookAt`.
  - Switch "Members can pay online", with the problem text shown when it can't be on.

- [ ] **Step 1: Failing tests** (mock the client):
  - Bad keys (client throws 401) → ValidationError, nothing stored.
  - Good keys → the stored secrets are ciphertext (≠ plaintext) and `secretLast4` matches.
  - Test key → `testMode` true.
  - Replace with a different key while a CREATED purchase exists → `prev*` set, with `prevRetireAt` ≥ purchase `createdAt` + 24 h.
  - Disconnect with an open purchase keeps the old keys in `prev*`.
  - Switch on refused with no plans ticked ("Tick "Sell online" on at least one plan"), and refused for a USD gym.
  - MANAGER → ForbiddenError. Feature off → FeatureNotInPlanError.
  - Ticking a TRIAL plan, or a plan with total < 100 → field error.
  - No audit row contains either secret: search `changes::text`.
- [ ] **Step 2: Run** `npx vitest run tests/integration/online-pay-settings.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the service, actions (`gymAction` with permission `payments.online.manage`) and pages.
- [ ] **Step 4: Run** the test plus `tests/integration/plans*.test.ts`, then `npx tsc --noEmit -p .` and `npx eslint . --ignore-pattern ".github/**"`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(payments): Razorpay settings and Sell online per plan`.

### Task 5: Shared sale core, purchases and exactly-once completion

**Files:**
- Modify: `src/server/services/billing/sell.ts`, `src/server/services/billing/shared.ts`
- Create: `src/server/services/online-pay/purchases.ts`, `src/server/services/online-pay/complete.ts`, `src/server/services/online-pay/notify.ts`
- Test: `tests/integration/online-pay-purchases.test.ts`, plus the existing billing tests, which must stay green unchanged

**Interfaces — Produces:**
- `recordMembershipSale(tx, ctx, args)`, extracted unchanged from `sellMembership`:
  - Args: `{ member: { id; prospect }, plan: MembershipPlan, startDate: DateString, today: DateString, priced?: { subtotalMinor; taxMinor; totalMinor }, pay: PayAtSale & { recordedById: string | null }, isTest?: boolean, shiftOverlap?: boolean }`.
  - Returns what `sellMembership` returns.
  - `priced` overrides the computed totals (the snapshot).
  - `shiftOverlap` moves the start after the latest overlapping membership instead of throwing.
  - `sellMembership` keeps its date-range check, member lookup and limit check, then calls it.
  - `payAtSale` takes `recordedById: string | null` and sets `isTest`.
  - PayAtSale `method` widens to include `"ONLINE"`. Staff validation schemas still allow only the three desk methods.
- `listOnlinePlans(member: MemberContext)` returns `{ available: boolean; testMode: boolean; plans: { id, name, durationDays, totalMinor, currency, startDate, current: boolean }[] }`.
  - The current plan is listed first.
  - `available` requires: feature on, switch on, connected, INR, gym writable, ≥ 1 sellable plan.
- `startPurchase(member, { planId }, meta)` returns `{ purchaseId, payUrl, status }`.
  - Checks `available` and that the plan is ticked, active, not TRIAL and has no `sellOnlineProblem`.
  - `assertWithinLimit(members)` when the member is a prospect.
  - Price via `priceMembershipSale`, start via `suggestedStartDate` logic.
  - Reuses a CREATED purchase of this member for the same plan and `totalMinor` younger than `reuseMinutes`.
  - Otherwise `createOrder({ amount: total, currency: "INR", receipt: purchaseId, notes: { gymId, memberId, planId } })`, then saves the row with the current `keyId`.
  - Runs in `onlinePayContext`.
- `purchaseStatus(member, purchaseId)` returns `{ status, planName, startDate, totalMinor, message }`.
  - 404 unless the purchase belongs to `member.memberId`.
  - When CREATED, calls `reconcilePurchase` first.
- `reconcilePurchase(gymId, purchaseId)`: `orderPayments(orderId)`, then:
  - the first `captured` → complete;
  - `authorized` → `capture(id, amount, currency)`, then complete;
  - only `failed` → `failureReason`, status FAILED.
- `completePurchase(gymId, { orderId, paymentId, verifiedBy: "checkout"|"webhook"|"reconcile" })`, in one transaction:
  - lock the row;
  - PAID → return it;
  - check the Razorpay payment's amount and currency against the snapshot (the caller passes the fetched `RzpPayment`), and set `applyError` on mismatch;
  - `recordMembershipSale` with `shiftOverlap: true`, `priced`, `pay { payNow:"full", method:"ONLINE", reference: paymentId, recordedById: null }`, `isTest`;
  - mark PAID with ids and `paidAt`;
  - notify the member (renewed), and staff (renewed, or paid_twice when another PAID purchase of this member was paid within 24 h, or late when it was EXPIRED or FAILED).
  - On a thrown error: a separate transaction writes `applyError` and sends the "not applied" staff alert, deduped per purchase.
- `keysFor(settings, keyId)`: the current set when it matches, else `prev*` when it matches, else null.
- `applyNow(ctx, purchaseId, meta)` and `checkNow(ctx, purchaseId)`: staff, `payments.record`; `reconcilePurchase` and completion again.

- [ ] **Step 1: Failing tests** (mock the client, fixtures with a connected test-mode gym and a ticked 6-month plan):
  - `listOnlinePlans` lists only ticked plans, current first, with `startDate` = day after the current membership ends; `available` false when the switch is off.
  - `startPurchase` twice for the same plan → one order; a different plan → a second order.
  - A prospect at the member limit → refused, and no order created.
  - `completes once`: completing creates the membership, invoice and payment (method ONLINE, reference `pay_x`, recordedById null, isTest true) and sends the member notification.
  - `concurrent completions apply once`: 8 parallel `completePurchase` calls → 1 membership, 1 payment.
  - `amount mismatch is not applied`: amount 1 → `applyError` set, staff alert, no membership.
  - `overlap shifts start`: the desk sold a plan after Pay → the online membership starts the day after it ends.
  - `plan unticked still applies`: plan unticked, switch off and plan archived after Pay → applied at the snapshot price.
  - `completes with previous keys after replace`: `keysFor` resolves `prev*`.
  - Reconcile: `authorized` → capture called, then PAID; only `failed` → FAILED with reason; a later captured payment on a FAILED purchase → PAID plus the "late" alert.
  - Paid twice → two memberships back to back plus the paid_twice alert.
  - `sellMembership` existing tests unchanged: run `tests/integration/billing*.test.ts`.
- [ ] **Step 2: Run** `npx vitest run tests/integration/online-pay-purchases.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Refactor first, with the billing tests green, then add the new files.
- [ ] **Step 4: Run** `npx vitest run tests/integration/online-pay-purchases.test.ts tests/integration/billing*.test.ts tests/integration/payments*.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(payments): online purchases with exactly-once completion`.

### Task 6: Webhook, payment page and confirm route

**Files:**
- Create:
  - `src/app/api/razorpay/webhook/[gymId]/route.ts`
  - `src/server/services/online-pay/webhook.ts`
  - `src/app/pay/[purchaseId]/page.tsx`, `src/app/pay/[purchaseId]/checkout.tsx` (client)
  - `src/app/api/pay/[purchaseId]/confirm/route.ts`
- Modify:
  - `src/proxy.ts`: for paths starting `/pay/` only, add `https://checkout.razorpay.com` to script-src, `frame-src https://api.razorpay.com https://checkout.razorpay.com`, and `https://api.razorpay.com https://lumberjack.razorpay.com` to connect-src.
  - `src/lib/gym-host.ts`: `/pay` handled like other main-site pages, so the top-level folder unit test passes.
- Test: `tests/integration/online-pay-webhook.test.ts`, `tests/unit/proxy-csp.test.ts` (extend if it exists)

**Interfaces — Produces:**
- `handleRazorpayWebhook(gymId, rawBody, signature)`:
  - `onlinePayContext(gymId)`, or 404.
  - Verify with the current webhook secret, then the previous one; otherwise `UnauthenticatedError` (401).
  - Set `lastWebhookAt`.
  - Events:
    - `payment.captured` / `payment.authorized` / `order.paid` → find the purchase by `payload.payment.entity.order_id` in this gym (none → 200, ignored), then `completePurchase` with the payment entity (capture first if authorized);
    - `payment.failed` → `failureReason`;
    - others → 200.
  - Body cap: 256 KB, like Meta's.
- The route answers 200 `{ ok: true }` after processing. Errors map like the Meta route.
- Pay page (server):
  - `verifyPayLink`, or a plain "This payment link has expired. Go back to the app and tap Pay again."
  - Loads the purchase in `onlinePayContext`.
  - Already PAID → "Paid. You can go back to the app."
  - Otherwise renders gym name, plan, start day, amount, a "Test mode" line, and `<Checkout keyId orderId amount name prefill />`. Never the secret.
  - `export const dynamic = "force-dynamic"`, `robots: noindex`.
- Checkout (client):
  - Loads `https://checkout.razorpay.com/v1/checkout.js` with the page nonce.
  - Opens on a "Pay ₹X" button press.
  - `handler(resp)` → POST `/api/pay/<id>/confirm` with the link params and `resp`.
  - On ok, shows "Paid. Go back to the app" and sets `location.href = "fitcrm://pay-return?purchase=<id>"`, with a button fallback "Back to the app".
  - On dismiss, shows "Payment not finished" with "Try again".
- Confirm route:
  - `verifyPayLink`; `keysFor(purchase.keyId)`; `checkoutSignatureOk`.
  - Bad → 400, nothing written.
  - Then fetch the payment via `orderPayments` (amount check) and `completePurchase(verifiedBy: "checkout")`.
  - Returns `{ status, message }`. Rate limited like other public POSTs (reuse the existing rate-limit helper).

- [ ] **Step 1: Failing tests:**
  - `rejects bad signature` (401, `lastWebhookAt` unchanged).
  - Gym A's secret posted to gym B's URL → 401.
  - `ignores other gym's order` (signed for gym B, order id belongs to gym A → 200, nothing written).
  - `payment.captured` → PAID. The same webhook twice → still one payment.
  - Previous-secret signature accepted while within retirement.
  - Confirm with a bad signature → 400. Confirm OK → PAID.
  - `pay link tamper` → page and confirm refuse.
  - CSP for `/pay/x` includes `checkout.razorpay.com`; `/login` does not.
- [ ] **Step 2: Run** `npx vitest run tests/integration/online-pay-webhook.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Read `node_modules/next/dist/docs/` on route handlers and dynamic params first.
- [ ] **Step 4: Run** the tests and `npx tsc --noEmit -p .`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(payments): Razorpay webhook and payment page`.

### Task 7: Mobile API endpoints

**Files:**
- Modify: `packages/shared/src/api/contract.ts`, `packages/shared/src/api/schemas.ts`, `packages/shared/openapi.json` (regenerate with the existing script), `tests/integration/mobile-api-matrix.test.ts` (sample bodies)
- Create:
  - `src/app/api/mobile/v1/member/online-pay/plans/route.ts`
  - `src/app/api/mobile/v1/member/online-pay/purchases/route.ts`
  - `src/app/api/mobile/v1/member/online-pay/purchases/[purchaseId]/route.ts`
- Test: `tests/integration/mobile-online-pay.test.ts`

**Interfaces — Produces** (tag "Payments", auth "member"):
- `memberOnlinePlans`: GET `/member/online-pay/plans`, response `onlinePlansResponseSchema` (the `listOnlinePlans` shape; dates ISO).
- `memberStartPurchase`: POST `/member/online-pay/purchases`, body `startPurchaseSchema`, response `{ purchaseId, payUrl }` (payUrl = absolute `${APP_URL}${payLinkPath}`), status 201.
- `memberPurchase`: GET `/member/online-pay/purchases/{purchaseId}`, response `purchaseStatusSchema { status, planName, startDate, totalMinor, message: string|null }`.

- [ ] **Step 1: Failing tests:**
  - plans → available and listed;
  - start → 201 with a payUrl that `verifyPayLink` accepts;
  - status after the mocked capture → PAID with the paid message;
  - `other member's purchase is 404`;
  - staff token → 403;
  - feature off → `available: false`, and start → 403 `feature_not_in_plan`;
  - matrix green.
- [ ] **Step 2: Run** `npx vitest run tests/integration/mobile-online-pay.test.ts tests/integration/mobile-api-matrix.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat(payments): member online payment API`.

### Task 8: Staff view, Online purchases tab and expiry job

**Files:**
- Modify:
  - `src/app/g/[gymSlug]/payments/page.tsx`: tabs "Payments" and "Online purchases" (when the feature is on); method label "Online (Razorpay)"; recorded-by "Member (online)"; Test badge; method filter includes Online.
  - `src/app/g/[gymSlug]/payments/actions.ts`: `checkNow`, `applyNow`.
  - Invoice and member membership lists: Test badge where `isTest`.
  - `scripts/jobs-run.ts`: an online-pay step.
- Create: `src/app/g/[gymSlug]/payments/online-purchases.tsx`, `src/server/services/online-pay/jobs.ts`
- Test: `tests/integration/online-pay-jobs.test.ts`, `tests/e2e/online-payments.spec.ts`

**Interfaces — Produces:**
- `listOnlinePurchases(ctx, { status?: "open"|"problem"|"all", page })`: open = CREATED; problem = CREATED with `applyError`, FAILED or EXPIRED.
  - Rows: member, plan, total, status, created, test, applyError.
  - Requires `payments.record`.
- `runOnlinePayJobs(db: OwnerClient, now)`: for each gym with settings, through `onlinePayContext`:
  - reconcile CREATED purchases older than 10 minutes and younger than 24 h;
  - mark CREATED older than `expireHours` EXPIRED, after one last reconcile;
  - clear `prev*` after `prevRetireAt` when no CREATED purchase uses `prevKeyId`;
  - delete a disconnected row (`keyId=""`) once its previous keys are cleared.
  - Returns counts. Logs counts only.

- [ ] **Step 1: Failing tests:**
  - The job expires a 25 h purchase, and reconciles a 15 min purchase whose mock payment is captured → PAID.
  - It clears the previous keys after retirement, and keeps them while an open purchase uses them.
  - E2E (owner): Settings → Online payments shows the key form and the webhook URL; ticking "Sell online" on a plan shows the "Online" badge; Payments shows the "Online purchases" tab.
- [ ] **Step 2: Run** `npx vitest run tests/integration/online-pay-jobs.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the job test, then (no integration run in parallel) `npx playwright test tests/e2e/online-payments.spec.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(payments): online purchases tab and expiry job`.

### Task 9: Member app renew sheet with online payment

**Files:**
- Modify: `mobile/src/components/home/renew-sheet.tsx`, `mobile/src/lib/member-queries.ts`, the membership screen's renew entry (where it opens the sheet), and `mobile/src/app/_layout.tsx` (deep link `pay-return` closes nothing; the browser session returns)
- Test: `mobile/tests/renew-online.test.tsx`

**Interfaces — Produces:**
- Queries and mutations:
  - `useOnlinePlans()`: query key `gymKey(slug,"online-plans")`, `meta: { sensitive: true }`.
  - `useStartPurchase()`.
  - `fetchPurchase(id)`.
- Sheet:
  - When `available`: plan rows (radio, current first, "<name> · ₹<total> · starts <D Mon>"), the test line when `testMode`, button "Pay ₹<total>", and link "Pay at the desk instead", which shows today's phone and address view.
  - Otherwise: today's view unchanged.
- Pay:
  - `startPurchase`, then `WebBrowser.openAuthSessionAsync(payUrl, "fitcrm://pay-return")`.
  - Then poll `fetchPurchase` every 2 s for up to 20 s, showing "Checking your payment…".
  - PAID → the paid message; invalidate membership, card and home-summary queries.
  - FAILED → "Payment not finished" with "Try again".
  - Still CREATED at 20 s → "We'll let you know when it's confirmed".

- [ ] **Step 1: Failing tests** (RNTL v14, routed fetch mock):
  - available → plan rows with the current plan first and the button "Pay ₹9,000";
  - not available → phone and address view;
  - Pay → `openAuthSessionAsync` called with the payUrl, then the status PAID → "Paid. Your 6 Months plan starts 15 Jan";
  - status FAILED → "Payment not finished";
  - test mode → test line shown;
  - "Pay at the desk instead" → phone view.
- [ ] **Step 2: Run** `cd mobile && npx jest tests/renew-online.test.tsx --forceExit`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `cd mobile && npx jest --forceExit`, `npx tsc --noEmit` and `npx eslint .` (from `mobile/`). Expected: PASS (all suites).
- [ ] **Step 5: Commit** `feat(mobile): pay for a plan online from the renew sheet`.

### Task 10: Docs and full verification

**Files:**
- Create: `docs/ONLINE_PAYMENTS.md` (owner setup steps, webhook, test mode, how completion and reconcile work, what staff see, refunds in Razorpay, troubleshooting)
- Modify: `README.md` (section "4d-5. Online plan payments")

- [ ] **Step 1:** Write the docs.
- [ ] **Step 2: Run** the full web suite with `npx vitest run`, then `npx tsc --noEmit -p .`, then `npx eslint . --ignore-pattern ".github/**"`. Expected: all green (note any known flake, such as biometric "ignores a resent batch", by name).
- [ ] **Step 3: Commit** `docs(payments): online plan payments guide`.

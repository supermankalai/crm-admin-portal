# WhatsApp automatic messages (Marketing part 3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A gym connects its own WhatsApp Business number; GymPilot then sends four automatic messages (welcome, membership expiring, membership expired, payment received) from that number, with owner-controlled wording, client consent, delivery status and a usage/cost view.

**Architecture:** All WhatsApp HTTP goes through one `WhatsAppGraph` interface (fetch implementation + in-memory fake), passed into services. Triggers write rows into a `WhatsAppMessage` outbox inside the same transaction as the member/payment save; the jobs worker (owner role, every minute) queues the daily reminders, sends, retries, polls templates/health and syncs usage. The public webhook only verifies and stores events through one `SECURITY DEFINER` function; the jobs worker processes them (no gym session exists in the webhook).

**Tech Stack:** Next.js 16 (read `node_modules/next/dist/docs/` before writing pages/routes), Prisma 7, PostgreSQL 18 RLS, zod (packages/shared), vitest (unit + integration), Playwright. Facebook JavaScript SDK on one page.

**Spec:** `docs/superpowers/specs/2026-12-20-whatsapp-messages-design.md`. Owner guide (draft): https://claude.ai/artifact/GArrrAydVE2VTn9MRYQaZG. Pattern to copy: Marketing part 2 (`src/server/meta/*`, `src/server/services/marketing/meta/*`, `tests/support/fake-meta.ts`, plan `docs/superpowers/plans/2026-12-13-marketing-part2-meta.md`).

## Global Constraints

- Schema `gym-admin-portal` (quote in raw SQL); app role `gym_app`; migrations via `npm run db:migrate`; **never `db:seed` the dev DB**. Run tests from `C:/superkalai/crm-admin-portal`.
- Env: new optional `META_WA_CONFIG_ID` (regex `^\d{5,25}$`). WhatsApp is enabled only when `metaConfig()` is non-null **and** `META_WA_CONFIG_ID` is set; otherwise the WhatsApp tab says "WhatsApp isn't set up on this server" and the webhook answers 503.
- Graph base `https://graph.facebook.com/{META_GRAPH_VERSION}`; 15 s timeout, `redirect: "error"`; logs carry HTTP status and Meta error code only — never phone numbers, names or message text.
- Tokens/PIN/parameters: `encryptField`/`encryptJson` with context `{ gymId, model: "WhatsAppConnection", field: "token"|"pin", recordId: connectionId }` and `{ gymId, model: "WhatsAppMessage", field: "params", recordId: messageId }`; never sent to the browser.
- Kinds `WELCOME | EXPIRING | EXPIRED | PAYMENT`. Template names `gp_welcome_<n>`, `gp_expiring_<n>`, `gp_expired_<n>`, `gp_payment_<n>` (n starts at 1, +1 per version); language `en`; category `UTILITY`; `parameter_format: "NAMED"`.
- Placeholders per kind (owner writes `{x}`, Meta gets `{{x}}`): WELCOME `name, gym`; EXPIRING and EXPIRED `name, gym, plan, end_date`; PAYMENT `name, gym, amount, paid_on`. Empty value → `-`.
- Default wording (exact):
  - WELCOME: `Hi {name}, welcome to {gym}! We're glad to have you. See you at the gym!`
  - EXPIRING: `Hi {name}, your {plan} membership at {gym} ends on {end_date}. Please renew at the front desk to keep training without a break.`
  - EXPIRED: `Hi {name}, your {plan} membership at {gym} ended on {end_date}. We'd love to see you back, renew at the front desk anytime.`
  - PAYMENT: `Hi {name}, we received {amount} at {gym} on {paid_on}. Thank you!`
- Wording rules: 10–1024 characters; only that kind's placeholders; may not start or end with a placeholder; warn (not block) on offer words `offer, discount, %, free, sale, cashback` (case-insensitive).
- `daysBefore` 1–14, default 3. Quiet hours (gym timezone): EXPIRING/EXPIRED sent 09:00–20:00; WELCOME/PAYMENT 08:00–21:00, otherwise held. Daily reminder queueing from 09:00 gym time.
- `notAfter`: WELCOME/PAYMENT created + 48 h; EXPIRING end of the end date (gym time); EXPIRED created + 3 days.
- Sending: ≤ 50 per gym per run; at-most-once (SENDING before the call; SENDING older than 10 min → FAILED `unknown_result`); retry backoff minutes 1, 5, 30, 120, 360 then every 360 until `notAfter`; payment-needed gyms retried every 30 min.
- Error classes (builder confirms against Meta's error-code page): payment `131042`; auth `190, 10, 102, 200–299` (reuse `isAuthError`); rate `4, 80007, 130429, 131056`; recipient/permanent `100, 131008, 131009, 131021, 131026`; template `132000–132069`; anything else and network/5xx → retry.
- STOP words (whole trimmed message, case-insensitive): `STOP`, `UNSUBSCRIBE`, `STOP ALL`.
- Polls: pending templates every 10 min; phone health hourly; usage nightly after 02:00 gym time (DAILY, last 35 days), manual refresh at most every 10 min.
- Permissions: see WhatsApp tab = `leads.view` (the spec's `marketing.view` does not exist; `leads.view` is what the Meta tab uses); connect/disconnect/switch/edit/bulk consent/usage refresh = `marketing.manage`; consent tick = `members.edit`; member's message list = `members.view`. Plan flag `featureMarketing` via `assertMarketing`. Support sessions read-only.
- Copy: plain words ("Connect WhatsApp", "Waiting for Meta", "Approved", "Rejected", "Payment needed", "Needs reconnecting"). The welcome trigger never fires for member **imports**.
- Do not commit without the user's go-ahead; each task's last step: report files changed.

## Review Focus

1. A client getting the same message twice: a double-submitted payment form, a worker crash mid-send, two worker runs overlapping, the daily job running every minute after 09:00 → exactly one message per dedupe key, at most one Meta call per row. → Task 5 test `dedupe across repeated runs`, Task 6 tests `stale SENDING becomes FAILED, never resent` and `two runs claim disjoint rows`.
2. A message to someone who did not agree, or replied STOP, or whose phone/consent changed after queueing → re-checked at send time, CANCELLED with reason. → Task 6 test `consent withdrawn after queueing cancels`.
3. A forged webhook (no/wrong `X-Hub-Signature-256`), or one for a phone number not connected to any gym → nothing stored. A STOP from a number shared by two members opts out both. → Task 2/6 tests.
4. A payment problem or revoked token at one gym → that gym pauses with one owner alert; other gyms keep sending; fixing it resumes without duplicates; messages past `notAfter` become EXPIRED. → Task 6 tests.
5. A gym switching a message off, disconnecting, or a payment being voided/refunded in full or a membership renewed while messages are queued → those messages CANCELLED, nothing sent. → Task 5 tests.

---

### Task 1: Settings, WhatsApp Graph client, shared rules

**Files:**
- Modify: `src/server/env.ts` (`META_WA_CONFIG_ID`), `src/server/meta/config.ts` (`whatsappConfig()`), `README.md` env list
- Create: `packages/shared/src/domain/whatsapp.ts`, `packages/shared/src/validation/whatsapp.ts`, `src/server/whatsapp/graph.ts`, `tests/support/fake-whatsapp.ts`
- Test: `tests/unit/whatsapp-domain.test.ts`

**Interfaces — Produces:**
- `whatsapp.ts`: `WA_KINDS = ["WELCOME","EXPIRING","EXPIRED","PAYMENT"] as const`, `type WaKind`; `WA_PLACEHOLDERS: Record<WaKind, readonly string[]>`; `WA_DEFAULT_BODY: Record<WaKind, string>`; `templateName(kind: WaKind, version: number) → string`; `toMetaBody(body: string) → string` (`{x}`→`{{x}}`); `checkBody(kind, body) → { errors: string[]; offerWarning: boolean }`; `fillParams(kind, values: Partial<Record<string,string>>) → { name: string; value: string }[]` (missing/empty → `-`, values trimmed to 60 chars); `renderBody(body, values) → string` (preview and history); `inQuietHours(kind: WaKind, localHour: number) → boolean`; `notAfterFor(kind, createdAt: Date, endDate: DateString | null, timeZone: string) → Date`; `classifyWaError(code: number | null) → "payment"|"auth"|"rate"|"permanent"|"template"|"retry"`; `waRetryAt(attempts: number, now: Date) → Date`; `isStopWord(text: string) → boolean`; `WA_ATTENTION_TEXT = { payment: {title,body}, reconnect: {title,body}, rejected: {title,body} }` (copy: "WhatsApp messages are paused" / "Add a payment method in Meta's WhatsApp Manager, then they resume."; "WhatsApp needs reconnecting" / "Reconnect in Marketing → WhatsApp."; "Meta rejected a WhatsApp message" / "Open Marketing → WhatsApp to see why.").
- `validation/whatsapp.ts` (with `type WaConnectInput`, `WaTemplateInput` inferred): `waConnectSchema { code: string 10–2000, wabaId: /^\d{5,25}$/, phoneNumberId: /^\d{5,25}$/, businessId: /^\d{5,25}$/ optional, coexistence: boolean }`; `waTemplateSchema { kind: enum, body: string, enabled: boolean, daysBefore: int 1–14 optional }`; `waConsentSchema { memberId, optIn: boolean }`.
- `graph.ts`: `interface WhatsAppGraph { exchangeCode(code): Promise<{ accessToken: string }>; phoneNumber(phoneNumberId, token): Promise<{ displayPhone: string; verifiedName: string; quality: string | null; nameStatus: string | null; limitTier: string | null }>; wabaInfo(wabaId, token): Promise<{ currency: string | null; name: string }>; canSee(wabaId, phoneNumberId, token): Promise<boolean>; subscribeApp(wabaId, token): Promise<void>; unsubscribeApp(wabaId, token): Promise<void>; register(phoneNumberId, token, pin: string): Promise<void>; createTemplate(wabaId, token, t: { name; body; examples: Record<string,string> }): Promise<{ id: string; status: string; category: string }>; getTemplates(wabaId, token, names: string[]): Promise<{ id; name; status; category; rejectedReason: string | null }[]>; deleteTemplate(wabaId, token, name, id): Promise<void>; sendTemplate(phoneNumberId, token, to: string, name: string, params: { name: string; value: string }[]): Promise<{ messageId: string }>; pricing(wabaId, token, startUnix: number, endUnix: number): Promise<{ date: DateString; category: string; volume: number; cost: number }[]> }`; `class WhatsAppApiError extends Error { status; code; subcode }`; `createWhatsAppGraph(cfg)`; `whatsappGraph(): WhatsAppGraph | null`. Token exchange is `GET /oauth/access_token` with `client_id`, `client_secret`, `code` only.
- `fake-whatsapp.ts`: `class FakeWhatsAppGraph implements WhatsAppGraph` with public state (`templates: Map<name, {...}>`, `sent: {to; name; params}[]`, `subscribed: Set`, `registered: Map`, `pricingRows`, `failNext: WhatsAppApiError | null`, `visible: boolean`).

- [ ] **Step 1: Failing unit tests** in `tests/unit/whatsapp-domain.test.ts`:
  - `toMetaBody(WA_DEFAULT_BODY.PAYMENT)` contains `{{amount}}` and `{{paid_on}}`; `checkBody("WELCOME", "Hi {name}, your {plan}")` → error naming `{plan}`; `checkBody("WELCOME","{name}, welcome")` → error (starts with placeholder); 9-character body → error; `checkBody("EXPIRING","Hi {name}, 20% off if you renew at {gym} today")` → `offerWarning: true`, no errors.
  - `fillParams("PAYMENT", { name: "Priya", gym: "RunAndFit", amount: "₹3,000" })` → 4 entries, `paid_on` = `-`.
  - `inQuietHours("WELCOME", 7)` true, `(…, 8)` false, `(…, 21)` true; `inQuietHours("EXPIRING", 8)` true, `(…, 19)` false, `(…, 20)` true.
  - `notAfterFor("WELCOME", t, null, "Asia/Kolkata")` = t + 48 h; `("EXPIRING", t, "2027-01-10", "Asia/Kolkata")` = 2027-01-10T18:29:59.999Z; `("EXPIRED", t, …)` = t + 72 h.
  - `classifyWaError(131042)` payment, `(190)` auth, `(130429)` rate, `(131026)` permanent, `(132015)` template, `(null)` retry, `(500)` retry.
  - `waRetryAt(0, t)` = +1 min, `(4, t)` = +360, `(9, t)` = +360.
  - `isStopWord(" stop ")` true, `("Stop all")` true, `("please stop calling")` false.
  - `templateName("EXPIRED", 3)` = `gp_expired_3`.
  - env: only `META_WA_CONFIG_ID="abc"` → error on that key.
- [ ] **Step 2:** `npx vitest run tests/unit/whatsapp-domain.test.ts` → FAIL (modules missing).
- [ ] **Step 3:** Implement the files (graph.ts copies `src/server/meta/graph.ts`'s `call`/error parsing; `sendTemplate` body `{ messaging_product: "whatsapp", to, type: "template", template: { name, language: { code: "en" }, components: [{ type: "body", parameters: params.map(p => ({ type: "text", parameter_name: p.name, text: p.value })) }] } }`; `createTemplate` body `{ name, language: "en", category: "UTILITY", parameter_format: "NAMED", components: [{ type: "BODY", text: toMetaBody(body), example: { body_text_named_params: [{ param_name, example }] } }] }`; `pricing` reads `pricing_analytics.start(..).end(..).granularity(DAILY).dimensions(["PRICING_CATEGORY"])`).
- [ ] **Step 4:** Same command → PASS; `npm run typecheck` passes.
- [ ] **Step 5:** Report files changed.

### Task 2: Database — tables, member consent, RLS, webhook store function

**Files:**
- Modify: `prisma/schema.prisma`, `packages/shared/src/domain/notifications.ts` (kind `WHATSAPP_ATTENTION` in `LEAD_KINDS`, staff only), `prisma/sql/002_grants.sql` (EXECUTE on the new function)
- Create: `prisma/migrations/20261220120000_whatsapp_messages/migration.sql`
- Test: `tests/integration/whatsapp-db.test.ts`

**Models:**
- enums `WaConnectionStatus` (CONNECTED, PAYMENT_NEEDED, NEEDS_RECONNECT, DISCONNECTED), `WaKind`, `WaTemplateStatus` (PENDING, APPROVED, REJECTED), `WaMessageStatus` (QUEUED, SENDING, SENT, DELIVERED, READ, FAILED, CANCELLED, EXPIRED), `WaConsentSource` (STAFF, BULK, JOIN_FORM, STOP_REPLY), `WaEventStatus` (PENDING, DONE, FAILED).
- `WhatsAppConnection` { id, gymId @unique, status, statusReason?, statusChangedAt, businessId?, wabaId, phoneNumberId @unique, displayPhone, verifiedName, quality?, nameStatus?, limitTier?, currency?, coexistence Boolean, tokenEnc?, pinEnc?, connectedById, connectedAt, pausedUntil DateTime?, lastHealthAt?, lastTemplatePollAt?, lastUsageSyncAt?, lastUsageRefreshAt?, createdAt, updatedAt } `@@unique([gymId, id])`.
- `WhatsAppTemplate` { gymId, kind, enabled Boolean false, daysBefore Int 3, liveName?, liveId?, liveBody?, liveCategory?, liveVersion Int 0, pendingName?, pendingId?, pendingBody?, pendingStatus WaTemplateStatus?, rejectReason?, submittedAt?, updatedAt } `@@id([gymId, kind])`.
- `WhatsAppMessage` { id cuid, gymId, memberId, kind, dedupeKey, templateName?, bodyEnc String? (the rendered wording that was sent, encrypted), paramsEnc, status, waMessageId? @unique, attempts Int 0, nextTryAt?, notAfter, errorCode Int?, errorText?, sentAt?, deliveredAt?, readAt?, createdAt, updatedAt } `@@unique([gymId, dedupeKey])`, `@@index([status, nextTryAt])`, `@@index([gymId, memberId, createdAt])`; member relation onDelete Cascade.
- `WhatsAppUsageDaily` { gymId, date @db.Date, category, volume Int, costMinor Int, currency, updatedAt } `@@id([gymId, date, category])`.
- `WhatsAppWebhookEvent` { id cuid, gymId, field, payload Json, status WaEventStatus PENDING, attempts Int 0, lastError?, receivedAt } `@@index([status, receivedAt])`.
- `Member` += `whatsappOptIn Boolean @default(false)`, `whatsappOptInAt DateTime?`, `whatsappOptInById String?`, `whatsappOptInSource WaConsentSource?`, `whatsappOptOutAt DateTime?`, `whatsappOptOutSource WaConsentSource?`. `Lead` += `whatsappUpdates Boolean @default(false)`. `NotificationType` += `WHATSAPP_ATTENTION`.

**Migration SQL beyond Prisma's DDL:** standard tenant policies + `forbid_gym_change` trigger on the 5 tenant tables (copy `20261213120000_marketing_meta`); `platform_admin_read` on `WhatsAppConnection`; function `app_wa_webhook_store(p_phone_number_id text, p_waba_id text, p_field text, p_payload jsonb) RETURNS text` (`SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp`, `REVOKE ALL … FROM PUBLIC`): gym = connection (status ≠ DISCONNECTED) matching the phone number id, else the WABA id; none → NULL; insert PENDING; return id.

- [ ] **Step 1: Failing integration tests** (`createTwoGyms`, TEST plan with `featureMarketing`, a CONNECTED connection for gym A with phone `"pn-a"`, WABA `"w-a"`):
  - `app_wa_webhook_store('pn-a', null, 'messages', '{}')` as the app role → id; `('pn-x', 'w-a', …)` → id (WABA match); `('pn-x','w-x',…)` → NULL; DISCONNECTED connection → NULL.
  - unique: a second connection with `phoneNumberId "pn-a"` for gym B → unique violation.
  - dedupe: two `WhatsAppMessage` rows with the same (gymId, dedupeKey) → unique violation.
  - RLS: gym B staff can't read gym A's connection/templates/messages; front desk of A can read the connection row; anonymous can't read any WhatsApp table.
  - deleting a member cascades their messages.
- [ ] **Step 2:** `npx prisma generate` then `npx vitest run tests/integration/whatsapp-db.test.ts` → FAIL.
- [ ] **Step 3:** Schema, migration, grants, notification kind/text.
- [ ] **Step 4:** `npm run db:migrate` (dev DB, no seed) and the same test → PASS; `npm run typecheck`.
- [ ] **Step 5:** Report files changed.

### Task 3: Templates — defaults, versions, editing, status

**Files:**
- Create: `src/server/services/whatsapp/templates.ts`, `src/server/services/whatsapp/shared.ts`
- Test: `tests/integration/whatsapp-templates.test.ts`

**Interfaces — Produces:**
- `shared.ts`: `whatsappCrypto(gymId, connectionId)` → `{ encToken, decToken, encPin, decPin }`; `assertWhatsApp(ctx)` (plan + configured); `loadConnection(tx, gymId)`.
- `submitDefaultTemplates(tx: Tx, graph: WhatsAppGraph, conn: { gymId; wabaId; token }) → void` — for each kind without a live or pending version: if Meta already has `gp_<kind>_*` (reconnect to the same WABA), adopt the newest approved one as live; else create version 1 with the default body as **pending** (enabled stays false).
- `saveTemplate(ctx, graph, input: WaTemplateInput) → { submitted: boolean }` — `marketing.manage`; `enabled`/`daysBefore` saved at once; turning a kind off cancels its QUEUED messages; a changed body → `checkBody` errors → `ValidationError`; a pending version already waiting → `ValidationError("Wait for Meta to review the previous change.")`; else `createTemplate(templateName(kind, liveVersion + 1), …)` → pending. Audit `whatsapp.template_saved` (kind, enabled, changed: boolean).
- `applyTemplateStatus(tx, graph, gymId, update: { name; status; category; rejectedReason }) → void` — pending APPROVED → becomes live (liveVersion+1, liveName/Id/Body/Category), the previous live template deleted from Meta (best effort), pending cleared; REJECTED → `pendingStatus REJECTED`, `rejectReason`, one `WHATSAPP_ATTENTION` (rejected) notification to `marketing.manage` staff; a live template reported PAUSED/DISABLED → `liveName` kept, kind treated as unavailable (no queueing) until it is APPROVED again.
- `pollPendingTemplates(db: OwnerClient, graph, now) → number` — gyms with a pending version and `lastTemplatePollAt` older than 10 min.
- `templateList(ctx) → { kind; enabled; daysBefore; liveBody: string | null; liveCategory; pending: { body; status; rejectReason } | null; available: boolean }[]` (`leads.view`).

- [ ] **Step 1: Failing tests:**
  - `submitDefaultTemplates` on a fresh WABA → 4 fake templates `gp_*_1` with `{{name}}`, all pending, all disabled; on a WABA that already has approved `gp_welcome_2` → welcome live = v2, no new template for welcome.
  - approval of `gp_welcome_1` → live body = default, `available` true; `saveTemplate` with a new body → `gp_welcome_2` pending while live stays v1; second save before review → refused; approval → live v2, `gp_welcome_1` deleted in the fake.
  - rejection → pending REJECTED with reason, one notification to the owner (not front desk); live version unchanged.
  - body with `{plan}` for WELCOME → `ValidationError`; offer words → saved, `offerWarning` returned in the list.
  - turning EXPIRING off cancels its QUEUED messages and keeps SENT ones.
  - front desk `saveTemplate` → `ForbiddenError`.
- [ ] **Step 2:** `npx vitest run tests/integration/whatsapp-templates.test.ts` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS; typecheck.
- [ ] **Step 5:** Report files changed.

### Task 4: Connect, reconnect, disconnect, connect page

**Files:**
- Create: `src/server/services/whatsapp/connect.ts`, `src/app/api/g/[gymSlug]/whatsapp/connect/route.ts`, `src/app/(legal)/meta/whatsapp/page.tsx` + `connect-client.tsx` (main-host page; `/meta` is already a shared path)
- Modify: `src/proxy.ts` (CSP for `/meta/whatsapp` only: `script-src` adds `https://connect.facebook.net`, `frame-src https://www.facebook.com https://web.facebook.com`, `connect-src` adds `https://graph.facebook.com https://www.facebook.com`)
- Test: `tests/integration/whatsapp-connect.test.ts`, `tests/unit/gym-host.test.ts` (CSP case)

**Interfaces — Produces:**
- `connectWhatsApp(ctx, graph, input: WaConnectInput) → { displayPhone; verifiedName }` — `marketing.manage` + `assertWhatsApp` + writable; `exchangeCode`; `canSee(wabaId, phoneNumberId)` false → `ValidationError("That WhatsApp number isn't shared with GymPilot. Try Connect again.")`; phone number connected to another gym → `ValidationError("This WhatsApp number is already connected to another gym.")`; `subscribeApp`; unless `coexistence`: `register` with a random 6-digit PIN; `phoneNumber` + `wabaInfo`; upsert connection CONNECTED (token/PIN encrypted; reconnect keeps templates and settings); create the 4 template rows if missing; `submitDefaultTemplates`; audit `whatsapp.connected` (display phone, verified name; no token). Registration failure → nothing stored, `AppError("Meta couldn't register this number …", "wa_register", 502)`.
- `disconnectWhatsApp(ctx, graph) → void` — cancels QUEUED messages (`CANCELLED`, reason `disconnected`), best-effort `unsubscribeApp`, token/PIN NULL, DISCONNECTED, audit.
- `whatsappStatus(ctx) → { configured; connection: { status; statusReason; displayPhone; verifiedName; quality; limitTier; coexistence; connectedAt } | null; setup: { paymentNeeded: boolean; anyEnabled: boolean; consentedMembers: number; members: number }; managePaymentUrl: string | null }` (`leads.view`; `managePaymentUrl` = `https://business.facebook.com/wa/manage/home/?waba_id=<id>` — builder confirms the WhatsApp Manager link).
- Route `POST /api/g/{gym}/whatsapp/connect` (JSON `waConnectSchema`, same-origin check as other `/api/g` POSTs) → `connectWhatsApp(…, whatsappGraph())` → `{ ok, redirect: gymUrl(slug, "/marketing/whatsapp", appOrigin) }`; errors → `{ error, message }` with status.
- Page `/meta/whatsapp?gym=<slug>`: server part checks session and `marketing.manage` on that gym (else redirect to login / 404), passes `appId`, `configId`, `graphVersion`; client part loads `https://connect.facebook.net/en_US/sdk.js` with the CSP nonce, `FB.init({ appId, version, xfbml: false })`, listens to `message` events from origins ending `facebook.com` with `type === "WA_EMBEDDED_SIGNUP"` (FINISH / FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING → keep ids + coexistence; CANCEL / ERROR → show message), calls `FB.login(cb, { config_id, response_type: "code", override_default_response_type: true, extras: { setup: {} } })`, posts code + ids to the route, then `location.assign(redirect)`. Copy: "Connect your WhatsApp Business number", "A Facebook window opens. Follow the steps there, then come back here."

- [ ] **Step 1: Failing tests:**
  - manager connects (fake visible) → connection CONNECTED, token not readable as plain text in the row, fake `subscribed` has the WABA, `registered` has the phone with a 6-digit PIN, 4 template rows, 4 pending fake templates, audit row without the token.
  - `coexistence: true` → no `register` call.
  - fake `visible = false` → `ValidationError`, nothing stored.
  - gym B connecting gym A's phone number id → `ValidationError`.
  - fake register throws → nothing stored, AppError `wa_register`.
  - reconnect → same row, templates untouched, status CONNECTED.
  - disconnect → DISCONNECTED, token NULL, QUEUED messages CANCELLED, unsubscribe failure still disconnects.
  - front desk → `ForbiddenError`; plan without marketing → refused; `whatsappStatus` for front desk has no key containing "token"/"pin".
  - CSP: request to `/meta/whatsapp` gets `connect.facebook.net` in `script-src`; `/login` does not.
- [ ] **Step 2:** `npx vitest run tests/integration/whatsapp-connect.test.ts tests/unit/gym-host.test.ts` → FAIL.
- [ ] **Step 3:** Implement (read `node_modules/next/dist/docs` on route handlers and `Script` with nonce first).
- [ ] **Step 4:** PASS; typecheck.
- [ ] **Step 5:** Report files changed.

### Task 5: Consent and queueing

**Files:**
- Create: `src/server/services/whatsapp/queue.ts`, `src/server/services/whatsapp/consent.ts`
- Modify: `src/server/services/members/commands.ts` (`createMember`: opt-in field + welcome; update: opt-in change), `packages/shared/src/validation/members.ts` (`whatsappOptIn: z.boolean().default(false)` on `memberSchema`), `src/server/services/marketing/tracking.ts` (`onMembershipSold`: welcome when `flipped.count > 0`; carry `lead.whatsappUpdates`; cancel EXPIRING/EXPIRED of earlier memberships on renewal), `src/server/services/billing/payments.ts` (`recordPayment` → payment; `refundPayment` full refund and `voidInvoice` → cancel), `src/server/services/billing/shared.ts` (`payAtSale` → payment), `src/server/services/marketing/join-form.ts` + `packages/shared/src/validation/marketing.ts` (`joinFormSchema.whatsappUpdates: z.boolean().default(false)` → `Lead.whatsappUpdates`), `src/server/services/marketing/trial.ts` (new prospect member gets `whatsappOptIn` from the lead, source JOIN_FORM, no welcome while prospect)
- Test: `tests/integration/whatsapp-queue.test.ts`

**Interfaces — Produces:**
- `queueMessage(tx: Tx, gymId: string, input: { memberId; kind: WaKind; dedupeKey: string; values: Record<string,string>; endDate?: DateString | null; now?: Date }) → "queued" | "skipped"` — applies every queueing rule (connection not DISCONNECTED, kind enabled and live version available, member has phone, opted in, not opted out, not deleted, not prospect); `INSERT … ON CONFLICT (gymId, dedupeKey) DO NOTHING`; params encrypted; `notAfter` from `notAfterFor`; `nextTryAt` = now.
- `cancelQueued(tx, gymId, where: { memberId?: string; kinds?: WaKind[]; dedupePrefix?: string }, reason: string) → number`.
- `queueDailyReminders(db: OwnerClient, gymId: string, now: Date) → { expiring: number; expired: number }` — only when gym local time ≥ 09:00; EXPIRING for ACTIVE memberships (plan type MONTHLY/QUARTERLY/YEARLY/CLASS_PACK) with `endDate = today + daysBefore` and no membership of that member (non-TRIAL, not CANCELLED) starting after it; EXPIRED for those with `endDate = today − 1`; keys `expiring:<id>:<endDate>` / `expired:<id>:<endDate>`; values `name` (first name), `gym`, `plan`, `end_date` (gym date format).
- `setConsent(ctx, input: { memberId; optIn: boolean }) → void` (`members.edit`; opt-in clears opt-out; opt-out cancels queued; audit `whatsapp.consent`).
- `bulkConsent(ctx, confirm: true) → { updated: number }` (`marketing.manage`; all non-deleted, non-prospect members with `whatsappOptIn = false` and no `whatsappOptOutAt`; source BULK; one audit entry with the count).
- Values: `name` = member first name; `gym` = gym name; `amount` = `formatMoney(amountMinor, currency)`; `paid_on` and `end_date` = `formatDate` in gym timezone.

- [ ] **Step 1: Failing tests** (connected gym, all four kinds enabled and live in the fake/template rows):
  - `createMember` with `whatsappOptIn: true` and a phone → one QUEUED WELCOME; without opt-in → none; WELCOME disabled → none; gym not connected → none; member **import** → none.
  - trial prospect (from a join-form lead with `whatsappUpdates: true`) → opt-in set, no welcome; selling them a MONTHLY plan → one WELCOME.
  - `recordPayment` 3,000 → PAYMENT with `amount` "₹3,000.00"-style formatted value; partial payment twice → two messages; zero-amount → none; `payAtSale` full → one.
  - full refund before sending → CANCELLED; partial refund → still QUEUED; `voidInvoice` → CANCELLED.
  - `queueDailyReminders` at 08:59 local → 0; at 09:00 with a membership ending in 3 days → 1 EXPIRING; `dedupe across repeated runs`: 60 runs → still 1; renewal already sold → 0; TRIAL plan → 0; FROZEN → 0; ended yesterday → 1 EXPIRED; `daysBefore` 5 → picks the day+5 membership only.
  - renewal sold after an EXPIRING was queued → it is CANCELLED.
  - `bulkConsent` → counts non-prospect members without opt-out; a member who replied STOP stays off; front desk → refused.
  - `setConsent(false)` cancels that member's QUEUED messages.
  - join form with `whatsappUpdates: true` → lead flag true.
- [ ] **Step 2:** `npx vitest run tests/integration/whatsapp-queue.test.ts` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS; existing `members`, `billing`, `marketing-*` integration tests still PASS; typecheck.
- [ ] **Step 5:** Report files changed.

### Task 6: Sender, webhook, health, usage, jobs, alerts

**Files:**
- Create: `src/server/services/whatsapp/send.ts`, `src/server/services/whatsapp/webhook.ts`, `src/server/services/whatsapp/usage.ts`, `src/server/services/whatsapp/jobs.ts`, `src/app/api/whatsapp/webhook/route.ts`
- Modify: `scripts/jobs-run.ts` (run `runWhatsAppJobs` when configured; log counts), `src/server/notifications/index.ts` (`whatsappAlerts`: one `WHATSAPP_ATTENTION` per connection status change to PAYMENT_NEEDED or NEEDS_RECONNECT, to `marketing.manage` staff, dedupe `wa-status:<connectionId>:<statusChangedAt ms>`)
- Test: `tests/integration/whatsapp-jobs.test.ts`

**Interfaces — Produces:**
- `sendDue(db: OwnerClient, graph, now) → { sent; failed; cancelled; expired; paused }` — per gym with status CONNECTED (or PAYMENT_NEEDED whose `pausedUntil` ≤ now): first stale SENDING (> 10 min) → FAILED `unknown_result`; QUEUED past `notAfter` → EXPIRED; claim ≤ 50 QUEUED due rows with `FOR UPDATE SKIP LOCKED` and set SENDING in one statement; skip rows in quiet hours (leave QUEUED, `nextTryAt` = next allowed local hour); re-check queueing rules → CANCELLED with reason; `sendTemplate(liveName, fillParams)` → SENT + `waMessageId`, `bodyEnc` = rendered live body; errors by `classifyWaError`: payment → row back to QUEUED, connection PAYMENT_NEEDED, `pausedUntil` = now + 30 min, stop this gym; auth → QUEUED, NEEDS_RECONNECT, stop; rate/retry → QUEUED with `waRetryAt`; permanent → FAILED with code/text; template → FAILED + refresh that template via `getTemplates`. A successful send from PAYMENT_NEEDED → CONNECTED.
- `storeWhatsAppWebhook(rawBody, signature) → number` (stored count) — `verifyMetaSignature` with the app secret (bad → `UnauthenticatedError`); for each `entry[].changes[]` call `app_wa_webhook_store(value.metadata?.phone_number_id ?? null, entry.id, field, value)` through `withAnonymous`; at most 100 changes.
- `processWebhookEvents(db: OwnerClient, now) → number` — PENDING events oldest first: `messages` → statuses (by `waMessageId`; order SENT < DELIVERED < READ, never backwards; `failed` → FAILED with error code/text; payment error code → PAYMENT_NEEDED) and incoming text with `isStopWord` → every member of that gym whose phone blind index matches `from` opted out (source STOP_REPLY) + queued cancelled; `message_template_status_update` / template category updates → `applyTemplateStatus`; `phone_number_quality_update`, `phone_number_name_update`, `account_update` → connection fields; account/partner removed → NEEDS_RECONNECT. Event → DONE (or FAILED with error after 5 attempts).
- `pollHealth(db, graph, now)` hourly per connection (`phoneNumber` → quality, name status, limit tier; auth error → NEEDS_RECONNECT).
- `syncUsage(db, graph, connection, now) → number` (rows; replaces the last 35 days; `costMinor` = round(cost × 100)); `refreshUsage(ctx, graph)` (`marketing.manage`, 10-min guard like `refreshSpend`); `usageView(ctx, month: "this"|"last") → { byKind: { kind; sent; delivered; read; failed }[]; cost: { category; volume; costMinor }[]; totalCostMinor: number; currency: string | null; syncedAt: Date | null }` (`leads.view`).
- `runWhatsAppJobs(db, graph, now = new Date()) → { queued; sent; failed; expired; events; templates; usage; errors }` — per active gym with the plan feature, each step in its own try/catch: `processWebhookEvents` (all gyms once), `queueDailyReminders`, `sendDue`, `pollPendingTemplates`, `pollHealth`, usage after 02:00 gym time once a night.
- Route `/api/whatsapp/webhook`: `GET` same challenge check as `src/app/api/meta/webhook/route.ts` (`META_WEBHOOK_VERIFY_TOKEN`); `POST` ≤ 256 KB → `storeWhatsAppWebhook` → `{ ok: true }`; 401 bad signature; 503 not configured.

- [ ] **Step 1: Failing tests:**
  - 3 QUEUED → 3 fake sends with named params, rows SENT with message ids; a 4th queued at 22:00 local (PAYMENT) stays QUEUED until 08:00 then sends.
  - `stale SENDING becomes FAILED, never resent`: a row SENDING for 11 min → FAILED, fake receives nothing for it.
  - `two runs claim disjoint rows`: two concurrent `sendDue` calls → each message sent once.
  - `consent withdrawn after queueing cancels`: opt-out after queueing → CANCELLED, not sent.
  - payment error 131042 → connection PAYMENT_NEEDED, the rest of that gym's queue untouched, another gym still sends, one alert to owner/manager (not front desk); after 30 min and a fake success → CONNECTED, queued messages sent once; messages past `notAfter` → EXPIRED.
  - 190 → NEEDS_RECONNECT, nothing else sent for that gym; 131026 → FAILED, no retry; 130429 → QUEUED with `nextTryAt` +1 min.
  - webhook: signed body with a `delivered` then `read` status → row READ; a late `sent` after `read` → stays READ; `failed` status → FAILED with code; unsigned → 401/throws, nothing stored; unknown phone number → nothing stored.
  - STOP from a phone shared by two members → both opted out (source STOP_REPLY), their queued messages CANCELLED.
  - template status webhook APPROVED for a pending version → live.
  - usage: fake pricing rows for 2 days × 1 category → 2 rows; re-sync replaces; `refreshUsage` twice within 10 min → second refused; `usageView` counts per kind from the outbox.
  - plan feature off → gym skipped.
- [ ] **Step 2:** `npx vitest run tests/integration/whatsapp-jobs.test.ts` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS; typecheck.
- [ ] **Step 5:** Report files changed.

### Task 7: Portal — WhatsApp tab, member page, member form, join form

**Files:**
- Create: `src/app/g/[gymSlug]/marketing/whatsapp/page.tsx`, `.../whatsapp/whatsapp-client.tsx` (switches, editor, bulk dialog, refresh button)
- Modify: `src/app/g/[gymSlug]/marketing/actions.ts` (`saveWhatsAppTemplateAction`, `disconnectWhatsAppAction`, `bulkWhatsAppConsentAction`, `refreshWhatsAppUsageAction` via `gymAction`), `marketing-shared.tsx` (tab `whatsapp` "WhatsApp" after "Meta ads", `leads.view`; banner on marketing pages when PAYMENT_NEEDED / NEEDS_RECONNECT), member form component (`src/components/members/member-form.tsx`: tick "WhatsApp updates — the client agreed to receive WhatsApp messages from the gym"), member detail page (WhatsApp section: consent switch with opt-out note, last 20 messages: kind label, rendered wording, status, time; `members.view`), `src/app/join/[gymSlug]/join-form.tsx` (second optional tick "Send me updates about my membership on WhatsApp", separate from the offers tick), `src/server/services/whatsapp/history.ts` (`memberMessages(ctx, memberId)`)
- Test: `tests/integration/whatsapp-portal.test.ts`

**Screens (WhatsApp tab):** not configured → one line; not connected → what it does + **Connect WhatsApp** (link to `${APP_URL}/meta/whatsapp?gym=<slug>` on the main host, `marketing.manage` only); connected → status card (number, name, quality, Reconnect/Disconnect), setup checklist (payment method link, switch on a message, "Mark all current members as agreed" button with confirmation dialog text "I confirm these clients agreed to receive WhatsApp messages from <gym>." showing the count), four message cards (switch, status chip Approved / Waiting for Meta / Rejected + reason / Not available, editor with placeholder buttons and live preview using sample values, offer-word warning, "days before" input on EXPIRING), usage (this month / last month: per-kind counts, Meta cost by category + total, "approximate — Meta's invoice is final", last synced, Refresh). `?error=` banners for connect failures.

- [ ] **Step 1: Failing tests:** `memberMessages` returns rendered bodies newest first and nothing for another gym's member; front desk gets the WhatsApp tab data without connection secrets and with `canManage: false`; `usageView` for a gym without a connection → zeros and `syncedAt: null`.
- [ ] **Step 2:** `npx vitest run tests/integration/whatsapp-portal.test.ts` → FAIL.
- [ ] **Step 3:** Implement services glue, pages, actions, forms.
- [ ] **Step 4:** PASS; `npm run typecheck`; `npm run lint`; dev server: the tab shows "isn't set up" without env, the member form saves the tick, the join page shows both ticks.
- [ ] **Step 5:** Report files changed.

### Task 8: Browser test, docs, full verification

**Files:**
- Create: `tests/e2e/marketing-whatsapp.spec.ts`
- Modify: `docs/MARKETING.md` (part 3 status), `README.md` (section "Marketing part 3: WhatsApp": env, how to test with the developer's own WhatsApp test account, webhooks need a published app, polls cover templates/health), `docs/DEPLOYMENT.md` (`META_WA_CONFIG_ID`, JS SDK allowed domain `gympilot.aatralx.com`, webhook URL and fields from the spec), the owner guide doc (only if the build changed anything it says)

- [ ] **Step 1:** e2e (seeded test DB; insert with the owner DB a CONNECTED connection for iron-temple, live templates, one SENT and one FAILED message for a member): owner opens Marketing → WhatsApp → sees the number, four message cards, usage; switches EXPIRING off and on; opens the member page → sees both messages with statuses; front desk sees the tab without Disconnect; `POST /api/whatsapp/webhook` unsigned → 401 or 503.
- [ ] **Step 2:** `npx playwright test tests/e2e/marketing-whatsapp.spec.ts` → FAIL before, PASS after.
- [ ] **Step 3:** Docs.
- [ ] **Step 4:** Full: `npm run db:migrate`, `npm run typecheck`, `npm run lint`, `npx vitest run`, build with `NEXT_DIST_DIR=.next-buildcheck npm run build`, marketing e2e specs.
- [ ] **Step 5:** Report files changed and how to test (manual: connect the developer's test WABA on production after deploy; add test recipients; switch on WELCOME; add a member with the tick).

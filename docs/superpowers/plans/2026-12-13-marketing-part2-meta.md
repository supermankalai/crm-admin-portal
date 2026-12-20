# Marketing Part 2 (Meta connect) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A gym connects its Facebook Page and ad account; Meta lead-ad leads become GymPilot leads by themselves, lead stages are sent back to Meta (Conversions API for CRM), and the overview shows ad spend against joins and revenue.

**Architecture:** All Meta HTTP goes through one `MetaGraph` interface (fetch implementation + an in-memory fake for tests), passed into services as a parameter. The public webhook stores events and processes them in `after()` through narrow `SECURITY DEFINER` functions (no gym session exists there); the jobs worker (owner role) retries events, polls forms, imports, sends the stage outbox and syncs spend, calling the same functions/services. A database trigger on `Lead` fills the stage outbox, so every stage-changing path (staff, fingerprint device, sale) is covered.

**Tech Stack:** Next.js 16 (read `node_modules/next/dist/docs/` before writing pages/routes; `after` from `next/server`), Prisma 7, PostgreSQL 18 RLS, zod (packages/shared), vitest (unit + integration), Playwright.

**Spec:** `docs/MARKETING_META.md` (decisions D1–D14). Part 1 spec `docs/MARKETING.md`. Flow: https://claude.ai/artifact/REjPmGdFz2HwLGKV4HkBXB

## Global Constraints

- Schema `gym-admin-portal` (quote in raw SQL); app role `gym_app`; migrations via `npm run db:migrate`; never `db:seed` the dev DB.
- Env (all or none): `META_APP_ID`, `META_APP_SECRET` (min 16), `META_LOGIN_CONFIG_ID`, `META_WEBHOOK_VERIFY_TOKEN` (min 16), `META_GRAPH_VERSION` default `v25.0` (regex `^v\d+\.\d+$`). Not configured → Meta tab says "Meta connect isn't set up on this server"; webhook 503.
- Graph base `https://graph.facebook.com/{version}`; dialog `https://www.facebook.com/{version}/dialog/oauth`; redirect URI `${APP_URL}/api/meta/callback`; every request 15 s timeout, `redirect: "error"`; logs contain only HTTP status and Meta error code/subcode.
- Tokens: `encryptField` with context `{ gymId, model: "MetaConnection", field: "userToken"|"pageToken", recordId: connectionId }`; never sent to the browser.
- Event names: NEW→`lead`, CONTACTED→`contacted`, TRIAL_BOOKED→`trial_booked`, TRIAL_VISITED→`trial_visited`, JOINED→`joined`. CAPI: `action_source: "system_generated"`, `custom_data.event_source: "crm"`, `custom_data.lead_event_source: "GymPilot"`, `user_data.lead_id` (number). Events older than 6 days → EXPIRED.
- Webhook retry backoff (minutes): 1, 5, 30, 120, 360; give up 24 h after receipt → FAILED for good.
- Import window 30 days; poll every 60 min per connection; spend: last 7 days, first jobs run after 02:00 gym time, manual refresh at most once per 10 min.
- Test lead = any answer value starting with `<test lead`.
- Permissions: connect/confirm/disconnect/refresh = `marketing.manage`; Meta tab = `leads.view`; money = `dashboard.financials`. Plan flag `featureMarketing` (no new flag).
- Copy: plain words ("Connect Facebook & Instagram", "Needs reconnecting", "Sent to Meta"). No "pipeline", "funnel" in UI text.
- Do not commit; the user commits. Each task's last step: report files changed.

## Review Focus

1. Duplicate leads from Meta resending a webhook, webhook + poll overlap, or the import re-running → exactly one lead per (gym, Meta lead ID). → Task 2 test `app_meta_lead_create is idempotent`, Task 3 test `poll after webhook adds nothing`.
2. A forged or replayed webhook (no/wrong `X-Hub-Signature-256`, body altered after signing, Page not connected to any gym) → 401 / ignored, nothing stored for any gym. → Task 3 tests.
3. A fingerprint punch (device context) moving a Meta lead to Trial visited must still enqueue the stage event (trigger `SECURITY DEFINER`) and not roll back the punch. → Task 2 test through `asApp({gymId, deviceId})`.
4. A revoked token (Meta error 190) in `after()`, polling, sending or spend → connection NEEDS_RECONNECT, one alert, work pauses, nothing crashes; reconnect resumes queued events. → Task 5 tests.
5. Front desk (no `dashboard.financials`) must never receive spend/revenue numbers in the overview payload, and no role other than `marketing.manage` can connect/disconnect. → Task 6 tests.

---

### Task 1: Settings, Graph client, shared Meta rules, legal pages

**Files:**
- Modify: `src/server/env.ts` (5 META_* vars + all-or-none refine), `README.md` §3 env list
- Create: `packages/shared/src/domain/meta.ts`, `src/server/meta/config.ts`, `src/server/meta/graph.ts`, `src/server/meta/signature.ts`, `tests/support/fake-meta.ts`
- Create: `src/app/(legal)/legal-info.ts`, `src/app/(legal)/privacy/page.tsx`, `src/app/(legal)/terms/page.tsx`
- Test: `tests/unit/meta-domain.test.ts`, `tests/unit/meta-signature.test.ts`

**Interfaces — Produces:**
- `meta.ts`: `META_EVENT_FOR_STAGE: Partial<Record<LeadStage, MetaEventName>>`; `type MetaEventName = "lead"|"contacted"|"trial_booked"|"trial_visited"|"joined"`; `type MetaFieldData = { name: string; values: string[] }[]`; `mapMetaLead(fields: MetaFieldData, disclaimers?: { checkbox_key: string; is_checked: string }[]) → { firstName: string; lastName: string; phone: string | null; email: string | null; goal: LeadGoal | null; preferredTime: PreferredTime | null; consent: boolean; note: string | null; test: boolean }` (full_name split on first space; first_name/last_name win; goal/time matched when the field name or answer contains goal/time words and an answer maps to a part 1 option — weight/fat→WEIGHT_LOSS, muscle/strength/bulk→MUSCLE_GAIN, fitness/health→GENERAL_FITNESS, sport→SPORT, morning→MORNING, afternoon/noon→AFTERNOON, evening/night→EVENING; every unmatched non-standard answer → note line `"<field name with _ as space>: <answers joined by ', '>"`; consent = any disclaimer checked "1"/"true"); `nextRetryAt(attempts: number, receivedAt: Date, now: Date) → Date | null` (null when past 24 h or attempts ≥ 5); `isAuthError(code: number) → boolean` (190, 10, 102, and 200–299); `MONEY_FROM_META(spend: string) → number` minor units (string decimal, round half up).
- `config.ts`: `metaConfig(): { appId; appSecret; loginConfigId; verifyToken; graphVersion } | null`.
- `signature.ts`: `verifyMetaSignature(rawBody: string, header: string | null, secret: string) → boolean` (constant-time, header `sha256=<hex>`); `parseSignedRequest(signed: string, secret: string) → { user_id: string } | null` (base64url `sig.payload`, HMAC-SHA256, algorithm must be `HMAC-SHA256`).
- `graph.ts`: `interface MetaGraph { exchangeCode(code, redirectUri): Promise<{ accessToken: string }>; listPages(token): Promise<{ id; name; accessToken; instagram: { id; username } | null }[]>; listAdAccounts(token): Promise<{ id; name; currency }[]>; listDatasets(token, adAccountId: string | null): Promise<{ id; name }[]>; subscribePage(pageId, pageToken): Promise<void>; unsubscribePage(pageId, pageToken): Promise<void>; listLeadForms(pageId, pageToken): Promise<{ id; name; status }[]>; getLead(leadgenId, pageToken): Promise<MetaLead>; listFormLeads(formId, pageToken, sinceUnix: number): Promise<MetaLead[]>; adInsights(adAccountId, token, since: DateString, until: DateString): Promise<MetaInsightRow[]>; sendEvents(datasetId, token, events: CapiEvent[]): Promise<{ received: number }> }`; `type MetaLead = { id; created_time: string; field_data: MetaFieldData; custom_disclaimer_responses?: …; form_id; ad_id?; ad_name?; adset_id?; campaign_id?; campaign_name?; platform?: "fb"|"ig"|string }`; `type MetaInsightRow = { date_start; ad_id; ad_name; adset_id; adset_name; campaign_id; campaign_name; spend; impressions; clicks; actions?: { action_type; value }[]; account_currency }`; `class MetaApiError extends Error { status; code; subcode }`; `createMetaGraph(cfg): MetaGraph` (follows `paging.next` up to 20 pages); `metaGraph(): MetaGraph | null` (from config).
- `fake-meta.ts`: `class FakeMetaGraph implements MetaGraph` with public arrays/maps the tests fill (`pages`, `adAccounts`, `datasets`, `forms`, `leads: Map<id, MetaLead>`, `insights`, `sent: {datasetId; events}[]`, `subscribed: Set<pageId>`, `failWith: MetaApiError | null`).
- Legal pages: `/privacy`, `/terms` public server pages using `LEGAL` constants (`companyName: "AATRALX"`, `productName: "GymPilot"`, `contactEmail`, `address`, `lastUpdated: "2026-12-13"`) with a visible "Draft — to be reviewed by AATRALX" line removed only by the owner editing `legal-info.ts` (`draft: true`). Privacy covers: who we are, data from gyms, data from Meta (Page/ad account names, lead form answers, ad spend; why; not sold; kept until the gym deletes or disconnects), data deletion (link `/meta/deletion`, and email), requests from public authorities, contact.

- [ ] **Step 1: Write failing unit tests**
  - `mapMetaLead([{name:"full_name",values:["Priya Raman"]},{name:"phone_number",values:["+919876543210"]},{name:"email",values:["p@x.in"]},{name:"what_is_your_goal?",values:["Lose weight"]},{name:"best_time_to_call",values:["Evening"]},{name:"anything_else",values:["knee injury"]}])` → `{ firstName:"Priya", lastName:"Raman", phone:"+919876543210", email:"p@x.in", goal:"WEIGHT_LOSS", preferredTime:"EVENING", consent:false, note:"anything else: knee injury", test:false }`.
  - `first_name`/`last_name` fields win over `full_name`; no phone field → `phone: null`.
  - any value `"<test lead: dummy data for full_name>"` → `test: true`.
  - disclaimer `{checkbox_key:"c1",is_checked:"1"}` → `consent: true`.
  - `nextRetryAt(0, t, t)` = t+1 min; `(4, t, t+…)` = +360 min; `(5, …)` null; receipt 25 h ago → null.
  - `isAuthError(190)` true, `(200)` true, `(4)` false.
  - `MONEY_FROM_META("1234.565")` 123457; `("0")` 0.
  - `META_EVENT_FOR_STAGE.LOST` undefined; `.JOINED` "joined".
  - signature: valid HMAC → true; one byte changed in body → false; header missing or without `sha256=` → false; `parseSignedRequest` round-trip with a test-built request → `{ user_id }`; wrong secret → null.
  - env: `parseEnv` with only `META_APP_ID` set → error naming the other META_* keys.
- [ ] **Step 2:** `npx vitest run tests/unit/meta-domain.test.ts tests/unit/meta-signature.test.ts` → FAIL (modules missing).
- [ ] **Step 3:** Implement the files above (graph.ts: URLSearchParams, `fetch` with `AbortSignal.timeout(15_000)`, errors parsed from `{ error: { code, error_subcode, message } }`).
- [ ] **Step 4:** Same command → PASS; `npm run typecheck` passes; open `/privacy` and `/terms` on the dev server → 200 without login.
- [ ] **Step 5:** Report files changed.

### Task 2: Database — tables, Lead columns, RLS, functions, stage trigger

**Files:**
- Modify: `prisma/schema.prisma` (models below; `Lead` + `metaLeadId String?`, `metaFormId`, `metaAdId`, `metaAdsetId`, `metaCampaignId`, `metaCampaignName`, `metaPlatform` (all `String?`), `metaTest Boolean @default(false)`, `@@unique([gymId, metaLeadId])`, `@@index([gymId, metaCampaignId])`; `createdVia` doc "STAFF, JOIN_FORM or META"; `LeadActivityKind` += `META_RECEIVED`, `META_REPEAT`; `NotificationType` += `META_RECONNECT`), `packages/shared/src/domain/marketing.ts` (`LEAD_ACTIVITY_KINDS`, labels "Lead ad received", "Enquired again via Meta ad"), `packages/shared/src/domain/notifications.ts` (kind `META_RECONNECT`, staff, preference `leads`, text "Meta needs reconnecting" / "Leads from Facebook and Instagram are paused. Reconnect in Marketing → Meta ads."), `prisma/sql/002_grants.sql` (EXECUTE on the new functions to the app role)
- Create: `prisma/migrations/20261213120000_marketing_meta/migration.sql`
- Test: `tests/integration/meta-db.test.ts`

**Models:**
- `MetaConnection` { id, gymId @unique, status `MetaConnectionStatus` (CONNECTED, NEEDS_RECONNECT, DISCONNECTED), statusReason String?, statusChangedAt, pageId, pageName, pageTokenEnc String?, userTokenEnc String?, instagramId?, instagramUsername?, adAccountId?, adAccountName?, adAccountCurrency?, datasetId?, datasetName?, connectedById (StaffMember id), connectedAt, importFrom DateTime?, lastLeadAt?, lastPollAt?, lastSpendSyncAt?, lastSpendRefreshAt?, createdAt, updatedAt } + `@@index([pageId])`.
- `MetaLeadForm` { id (Meta form id), gymId, connectionId, name, status, newestLeadAt DateTime?, updatedAt } `@@id`-style unique (gymId, id).
- `MetaWebhookEvent` { id cuid, gymId, leadgenId, formId?, adId?, pageId, metaCreatedAt?, receivedAt, status `MetaEventStatus` (PENDING, PROCESSING, DONE, SKIPPED, FAILED), attempts Int 0, nextTryAt DateTime?, lastError String?, leadId String?, viaImport Boolean false } `@@unique([gymId, leadgenId])`, `@@index([status, nextTryAt])`.
- `MetaConversionEvent` { id cuid, gymId, leadId, metaLeadId, eventName String, eventTime, valueMinor Int?, currency String?, status `MetaSendStatus` (PENDING, SENT, FAILED, EXPIRED), attempts, nextTryAt?, sentAt?, lastError?, createdAt } `@@unique([leadId, eventName])`, `@@index([status, nextTryAt])`; lead relation onDelete Cascade.
- `MetaAdSpendDaily` { gymId, date @db.Date, adId, adName, adsetId, adsetName, campaignId, campaignName, spendMinor Int, currency, impressions Int, clicks Int, metaLeads Int, updatedAt } `@@id([gymId, date, adId])`, `@@index([gymId, campaignId])`.
- `MetaConnectPending` { id, gymId, userId, dataEnc String, expiresAt } (tenant table; one per gym+user, replaced on each callback).
- `MetaDeletionRequest` { code @id, userHash, createdAt } (platform table: RLS on, no app policies; written only by function).

**Migration SQL (beyond Prisma's DDL):** standard tenant policies (read/insert/update/delete as part 1) and `forbid_gym_change` trigger on the 6 tenant tables; `platform_admin_read` on `MetaConnection` (`app_is_platform_admin()`); functions (all `SECURITY DEFINER SET search_path = "gym-admin-portal", pg_temp`, `REVOKE ALL … FROM PUBLIC`, EXECUTE granted in 002_grants.sql):
- `app_meta_webhook_store(p_page_id text, p_leadgen_id text, p_form_id text, p_ad_id text, p_created timestamptz) RETURNS text` — gym = the CONNECTED/NEEDS_RECONNECT connection with that Page; none → NULL; insert PENDING (status SKIPPED when the gym isn't ACTIVE/TRIAL or lacks `featureMarketing`) `ON CONFLICT (gymId, leadgenId) DO NOTHING`; returns the new event id, or NULL when it existed/ignored.
- `app_meta_event_claim(p_event_id text) RETURNS TABLE(gym_id text, connection_id text, page_id text, page_token_enc text, leadgen_id text, via_import boolean, timezone text)` — only when the event is PENDING (or FAILED with `nextTryAt <= now()`), connection CONNECTED, gym active with the feature; sets PROCESSING, attempts+1; else no row.
- `app_meta_lead_create(p_event_id, p_lead_id, p_first, p_last, p_phone_enc, p_phone_bi, p_email, p_goal, p_time, p_consent boolean, p_note_enc, p_platform, p_form_id, p_ad_id, p_adset_id, p_campaign_id, p_campaign_name, p_test boolean, p_created timestamptz, p_bad_phone boolean) RETURNS text` — event must be PROCESSING. If a lead with (gym, leadgen) exists → mark DONE, return 'exists'. If an open lead has the phone blind index → history `META_REPEAT` (automatic, body "Enquired again via Meta ad · <campaign>"), set the lead's meta IDs only if empty, DONE, return 'repeat'. Else insert the lead (`source` = INSTAGRAM when platform 'ig' else FACEBOOK, `sourceDetail` = campaign name ≤120, `createdVia` 'META', `createdAt` = p_created, `newNotifiedAt` = now() when the event is `viaImport`), history `META_RECEIVED` ("From <Instagram|Facebook> lead ad · <campaign>", plus a second entry "Check this number" when p_bad_phone), set event DONE + leadId, connection `lastLeadAt`; return 'created'.
- `app_meta_event_skip(p_event_id text, p_reason text)` — PROCESSING → SKIPPED with reason.
- `app_meta_event_fail(p_event_id text, p_error text, p_next_try timestamptz, p_reconnect boolean)` — PROCESSING → FAILED (`nextTryAt` = p_next_try; NULL = given up); when p_reconnect, the gym's connection → NEEDS_RECONNECT with `statusReason` = p_error, `statusChangedAt` = now().
- `app_meta_deletion_record(p_user_hash text, p_code text) RETURNS void`.
- Trigger `meta_lead_stage_event` AFTER INSERT OR UPDATE OF stage ON "Lead" FOR EACH ROW WHEN (NEW."metaLeadId" IS NOT NULL AND NOT NEW."metaTest") → function `app_meta_enqueue_stage()` (SECURITY DEFINER): skip when UPDATE and stage unchanged; event name per Global Constraints (LOST → nothing); event time: NEW → `NEW."createdAt"`, TRIAL_VISITED → `COALESCE(NEW."trialVisitedAt", now())`, JOINED → `COALESCE(NEW."joinedAt", now())`, else now(); `valueMinor`/`currency` (gym currency) for JOINED; status EXPIRED when event time < now() − 6 days, else PENDING with `nextTryAt` now(); `ON CONFLICT (leadId, eventName) DO NOTHING`.

- [ ] **Step 1: Write failing integration tests** in `tests/integration/meta-db.test.ts` (fixtures: `createTwoGyms`, TEST plan with `featureMarketing: true`, a CONNECTED `MetaConnection` for gym A with pageId `"p-a"`):
  - `app_meta_webhook_store('p-a','L1',…)` as the app role (`asApp({}, …)`) returns an id; again → NULL; `'p-unknown'` → NULL; gym A with feature off → event SKIPPED.
  - claim returns gym A's token for a PENDING event; second claim → no row; claim for a NEEDS_RECONNECT connection → no row.
  - `app_meta_lead_create is idempotent`: create → 'created' (lead source FACEBOOK, createdVia META, createdAt = p_created, history META_RECEIVED); a second event for the same leadgen → 'exists', still 1 lead.
  - open lead with the same phone → 'repeat', 1 lead, history META_REPEAT.
  - import event → lead `newNotifiedAt` not null.
  - trigger: inserting a Meta lead → one PENDING `lead` event; moving to CONTACTED → `contacted`; moving back to NEW and again to CONTACTED → still one `contacted`; LOST → none; `metaTest` lead → none; a lead created 10 days ago → `lead` event EXPIRED; JOINED → `joined` with valueMinor and gym currency.
  - device context: `asApp({ gymId: A, deviceId }, tx => tx.lead.updateMany(... stage TRIAL_VISITED))` succeeds and enqueues `trial_visited`.
  - RLS: gym B staff context sees no gym A `MetaConnection`/events; front desk of A can read the connection; anonymous context can't read `MetaConnection`.
  - `app_meta_event_fail(…, reconnect=true)` → connection NEEDS_RECONNECT with reason.
- [ ] **Step 2:** `npm run db:migrate` then `npx vitest run tests/integration/meta-db.test.ts` → FAIL (functions missing) — write the migration after watching the test file fail on missing models (`npx prisma generate` first if needed).
- [ ] **Step 3:** Schema, migration, grants, shared kinds/notification text.
- [ ] **Step 4:** `npm run db:migrate` (dev DB, no seed) and `npx vitest run tests/integration/meta-db.test.ts` → PASS; `npm run typecheck` passes.
- [ ] **Step 5:** Report files changed.

### Task 3: Leads in — processing service, webhook route

**Files:**
- Create: `src/server/services/marketing/meta/process.ts`, `src/server/services/marketing/meta/webhook.ts`, `src/app/api/meta/webhook/route.ts`
- Test: `tests/integration/meta-leads-in.test.ts`

**Interfaces:**
- Consumes: Task 1 `MetaGraph`, `mapMetaLead`, `nextRetryAt`, `isAuthError`, `verifyMetaSignature`; Task 2 functions.
- Produces: `type MetaRunner = <T>(fn: (tx: Tx) => Promise<T>) => Promise<T>` (web: `withAnonymous`; jobs: `(fn) => owner.$transaction(fn)`); `processMetaEvent(run: MetaRunner, graph: MetaGraph, eventId: string, now = new Date())` (each function call in its own `run`, the Graph call outside any transaction) → Promise<"created"|"repeat"|"exists"|"skipped"|"failed"|"not_claimed">` — claim → decrypt Page token → `graph.getLead` → `mapMetaLead` → no phone → skip "no phone" → encrypt phone (`leadCrypto` with the new lead id) / blind index of normalised phone (fall back to digits only, `bad_phone` true) → note encrypted → `app_meta_lead_create`; on `MetaApiError` → `app_meta_event_fail(nextRetryAt(...), isAuthError(code))`; any other error → fail with retry.
- `storeWebhook(rawBody: string, signature: string | null) → Promise<string[]>` (new event ids) — throws `UnauthenticatedError` on bad signature, `AppError(503,"meta_unavailable")` when not configured; parses `{ object: "page", entry: [{ id, changes: [{ field: "leadgen", value: { leadgen_id, page_id, form_id, ad_id, created_time } }] }] }`, ignores other fields; at most 100 changes per call.
- Route: `GET` echoes `hub.challenge` when `hub.mode === "subscribe"` and `hub.verify_token` matches (constant time), else 403; `POST` body ≤ 256 KB, `storeWebhook`, respond `{ ok: true }`, then `after(() => Promise.all(ids.map(id => processMetaEvent(withAnonymous, metaGraph()!, id))))` with errors logged.

- [ ] **Step 1: Failing tests** (FakeMetaGraph; call services directly; sign bodies with the test secret set in the test env):
  - signed `leadgen` body for page `p-a` → one event, processing creates a FACEBOOK lead with mapped name/phone/goal and note; `platform: "ig"` → INSTAGRAM.
  - unsigned / wrong signature / body changed after signing → throws `UnauthenticatedError`, no events.
  - unknown Page → no events, no error.
  - same body twice → one event, one lead.
  - `poll after webhook adds nothing` — placeholder here, asserted in Task 5.
  - fake getLead throws `MetaApiError(code 190)` → event FAILED, connection NEEDS_RECONNECT; code 4 (rate limit) → FAILED with `nextTryAt` ≈ +1 min, connection still CONNECTED.
  - lead with no phone → event SKIPPED with reason "no phone", no lead.
  - test lead values → lead `metaTest: true`, no conversion event.
  - GET verify: right token → challenge body; wrong → 403.
- [ ] **Step 2:** `npx vitest run tests/integration/meta-leads-in.test.ts` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Same → PASS; typecheck.
- [ ] **Step 5:** Report files changed.

### Task 4: Connect, confirm, disconnect

**Files:**
- Create: `src/server/services/marketing/meta/connect.ts`, `src/app/api/g/[gymSlug]/marketing/meta/connect/route.ts`, `src/app/api/meta/callback/route.ts`
- Test: `tests/integration/meta-connect.test.ts`

**Interfaces — Produces:**
- `startConnect(ctx: TenantContext) → { url: string; stateCookie: string }` — `marketing.manage` + plan; state = random 32 bytes base64url; cookie value `"<gymSlug>.<state>.<hmac>"` (HMAC-SHA256 with a key derived from `AUTH_SECRET`, `"meta-state"`), httpOnly, secure in production, sameSite lax, path `/api/meta`, 10 min; dialog URL params `client_id`, `redirect_uri`, `config_id`, `response_type=code`, `state`, `override_default_response_type=true`.
- `checkState(cookie: string | undefined, state: string | null) → { gymSlug } | null`.
- `finishCallback(ctx, graph, code) → void` — exchange code, list pages (max 25)/ad accounts/datasets (datasets for every ad account and the business, de-duplicated, max 50), store `MetaConnectPending` (encrypted JSON, 30 min, replacing the user's previous one). Audit `meta.connect_started`.
- `pendingChoices(ctx) → { pages: { id; name; instagramUsername }[]; adAccounts: { id; name; currency }[]; datasets: { id; name }[] } | null` (no tokens).
- `saveConnection(ctx, graph, input: { pageId; adAccountId: string | null; datasetId: string | null }) → void` — validates ids are in the pending choice; `graph.subscribePage`; `graph.listLeadForms` → `MetaLeadForm` rows; upsert `MetaConnection` (CONNECTED, tokens encrypted, `importFrom` = now − 30 days, `connectedById` = ctx staff id); delete pending; audit `meta.connected` (page/ad account names, no tokens). Reconnect = same call; when the Page changes, the old Page is unsubscribed (best effort).
- `disconnect(ctx, graph) → void` — best-effort `unsubscribePage`; tokens NULL; status DISCONNECTED; audit `meta.disconnected`.
- `refreshDatasets(ctx, graph) → void` — re-list datasets into a new pending choice with only datasets (for "Look again").
- `metaStatus(ctx) → { configured: boolean; connection: {...no tokens} | null; forms; counts: { leadsThisWeek; skippedThisWeek; sentThisWeek; waitingToSend; failedThisWeek } }` (`leads.view`).
- Validation in `packages/shared/src/validation/marketing.ts`: `metaConnectSchema { pageId: string 1–40 digits, adAccountId: /^act_\d{1,30}$/ | "", datasetId: /^\d{1,30}$/ | "" }`.
- Routes: `GET /api/g/{gym}/marketing/meta/connect` → `getGymAccess` → `startConnect` → set cookie, 302 to dialog (404 when no access; redirect back to the Meta tab with `?error=` when not allowed or not configured). `GET /api/meta/callback` → `checkState` → `getGymAccess(gymSlug)` → `finishCallback(…, metaGraph())` → 302 `/g/{gym}/marketing/meta/confirm`; Meta `error` param or any failure → 302 `/g/{gym}/marketing/meta?error=<code>` (codes: `cancelled`, `state`, `meta`); clear cookie.

- [ ] **Step 1: Failing tests:**
  - `startConnect` for a manager → URL with config_id and redirect_uri `${APP_URL}/api/meta/callback`; front desk → `ForbiddenError`; plan without marketing → `FeatureNotInPlanError`/Forbidden.
  - `checkState` rejects a tampered cookie, a different state, a missing cookie.
  - `finishCallback` + `pendingChoices` → lists without tokens; `saveConnection` with a page not in the choice → `ValidationError`; valid → connection CONNECTED, Page subscribed in the fake, forms stored, `importFrom` ≈ 30 days ago, pending deleted, audit row without token text.
  - reconnect with another Page → old Page unsubscribed.
  - `disconnect` → tokens NULL, DISCONNECTED, Page unsubscribed; a fake failure on unsubscribe still disconnects.
  - `metaStatus` for front desk → connection without tokens (assert no key containing "Token").
- [ ] **Step 2:** `npx vitest run tests/integration/meta-connect.test.ts` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS; typecheck.
- [ ] **Step 5:** Report files changed.

### Task 5: Jobs — retries, polling and import, stage sender, spend, reconnect alert

**Files:**
- Create: `src/server/services/marketing/meta/jobs.ts`, `src/server/services/marketing/meta/spend.ts`
- Modify: `scripts/jobs-run.ts` (call `runMetaJobs` when configured; log counts), `src/server/notifications/index.ts` (`metaAlerts`: one `META_RECONNECT` per connection status change to owners/managers, dedupe `meta-reconnect:<connectionId>:<statusChangedAt ms>`; only when the plan has marketing)
- Test: `tests/integration/meta-jobs.test.ts`

**Interfaces — Produces:**
- `runMetaJobs(db: OwnerClient, graph: MetaGraph, now = new Date()) → Promise<{ retried; polled; imported; sent; expired; spendSynced; errors }>` — per CONNECTED connection of an active gym with the feature, each step in its own try/catch:
  1. retry: events FAILED with `nextTryAt <= now` → `processMetaEvent`.
  2. poll when `importFrom` set or `lastPollAt` older than 60 min: refresh forms; for each form `listFormLeads(since = importFrom ?? newestLeadAt ?? now − 1 h)` → `app_meta_webhook_store` (import flag when `importFrom` set: an `UPDATE … SET "viaImport" = true` on the returned id) → process; update `newestLeadAt`, `lastPollAt`; clear `importFrom`.
  3. send: PENDING/FAILED-due conversion events of gyms whose connection has a dataset, batches of ≤ 500 per dataset → `graph.sendEvents` → SENT + `sentAt`; MetaApiError → attempts+1, backoff as webhook retries, auth error → NEEDS_RECONNECT; events whose `eventTime` < now − 6 days → EXPIRED.
  4. spend when `lastSpendSyncAt` is before today's 02:00 (gym timezone) and now ≥ that time, or never synced → `syncSpend`.
- `syncSpend(db: Tx | OwnerClient, graph, connection, today: DateString) → number` (rows) — `adInsights(adAccountId, token, today − 6, today)`; delete that gym's rows in the range, insert new (`spendMinor` via `MONEY_FROM_META`, `metaLeads` = sum of `actions` with `action_type` `lead` or `onsite_conversion.lead_grouped`); `lastSpendSyncAt` = now.
- `refreshSpend(ctx: TenantContext, graph) → void` (`marketing.manage`; refused with a friendly `ValidationError` "Refreshed a moment ago — try again in a few minutes" when `lastSpendRefreshAt` < 10 min ago); audit `meta.spend_refreshed`.
- CAPI event payload: `{ event_name, event_time: unix seconds, action_source: "system_generated", user_data: { lead_id: Number(metaLeadId) }, custom_data: { event_source: "crm", lead_event_source: "GymPilot", value?: valueMinor / 100, currency? } }`.

- [ ] **Step 1: Failing tests:**
  - import: connection with `importFrom` and 3 fake leads in a form (one older than the window is not returned by the fake's `since` filter) → 2 leads, both `newNotifiedAt` set, `importFrom` cleared; run again → no new leads.
  - `poll after webhook adds nothing`: a lead already created by the webhook path is returned by the poll → still 1 lead.
  - due FAILED event is retried and becomes DONE.
  - sender: 3 PENDING events → one `sendEvents` call with 3 events in the documented shape (joined has value/currency); SENT; connection without dataset → stay PENDING; 7-day-old PENDING → EXPIRED; fake 190 → NEEDS_RECONNECT, events stay retryable; after reconnect (status CONNECTED) the next run sends them.
  - spend: insights for 2 ads × 2 days → 4 rows with minor units; re-run with changed spend replaces, no duplicates; not re-synced the same night; `refreshSpend` twice within 10 min → second refused.
  - alert: NEEDS_RECONNECT → one META_RECONNECT notification to the owner and manager, not to front desk; regenerate → no duplicate.
  - plan feature off → `runMetaJobs` skips the gym.
- [ ] **Step 2:** `npx vitest run tests/integration/meta-jobs.test.ts` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS; typecheck.
- [ ] **Step 5:** Report files changed.

### Task 6: Portal — Meta ads tab, confirm page, overview, lead page, admin column

**Files:**
- Create: `src/app/g/[gymSlug]/marketing/meta/page.tsx`, `src/app/g/[gymSlug]/marketing/meta/confirm/page.tsx`, `src/app/g/[gymSlug]/marketing/meta/meta-actions.tsx` (client buttons), `src/server/services/marketing/meta/overview.ts`
- Modify: `src/app/g/[gymSlug]/marketing/actions.ts` (actions `saveMetaConnectionAction`, `disconnectMetaAction`, `refreshMetaSpendAction`, `lookAgainDatasetsAction` via `gymAction`), `marketing-shared.tsx` (tab `meta` "Meta ads", visible with `leads.view`; `MetaBanner` for NEEDS_RECONNECT on every marketing page), `src/app/g/[gymSlug]/marketing/page.tsx` (spend cards, Meta leads bars, campaign table above "Where leads come from"), `src/server/services/marketing/queries.ts` (`getLead` returns `meta: { platform; campaignName; adId; formId; test; sent: Record<MetaEventName, Date | null> } | null`; board/list cards carry `metaTest`), `leads/[leadId]/page.tsx` (badge "Facebook lead ad"/"Instagram lead ad", campaign line, "Test" badge, "Sent to Meta ✓" on history entries matching sent events), `board.tsx` + `leads/page.tsx` ("Test" badge), `src/app/admin/gyms/page.tsx` + `gyms-table.tsx` (column "Meta": Connected / Needs reconnecting / —)
- Test: `tests/integration/meta-overview.test.ts`

**Interfaces — Produces:**
- `metaOverview(ctx, opts: { days: number }) → { connected: boolean; currency: string | null; currencyDiffers: boolean; spendMinor: number | null; costPerLeadMinor: number | null; costPerJoinMinor: number | null; revenueOverSpend: number | null; funnel: { leads; contacted; trialVisits; joined }; campaigns: { campaignId; name; spendMinor: number | null; leads; trialVisits; joined; costPerJoinMinor: number | null; revenueMinor: number | null }[] }` — leads = Meta leads (non-test) created in the period; contacted = those leads whose stage is now anything but NEW; trialVisits = `trialVisitedAt` in period; joined = `joinedAt` in period; spend from `MetaAdSpendDaily` in the period; all money fields null without `dashboard.financials`; campaigns sorted by spend desc, campaigns with leads but no spend included.
- Meta tab states per spec "Screens"; errors from `?error=` shown as a banner ("You cancelled the Meta window.", "That link expired — try Connect again.", "Meta didn't answer — try again in a minute.").

- [ ] **Step 1: Failing tests:** `metaOverview` with seeded spend rows (₹11,200 + ₹7,200) and leads (2 campaigns, 1 test lead, 1 joined ₹4,500) → spend 1_840_000 minor, test lead excluded, campaign rows matched by id, cost per join = spend / joins; front desk → every money field null; gym without connection → `connected: false` and zeros; `metaStatus` counts week numbers.
- [ ] **Step 2:** `npx vitest run tests/integration/meta-overview.test.ts` → FAIL.
- [ ] **Step 3:** Implement services, pages and actions (read `node_modules/next/dist/docs/01-app` for page props/actions first).
- [ ] **Step 4:** PASS; `npm run typecheck`; `npm run lint`; dev server: Meta tab renders "not set up" (no META_* in dev `.env`), overview unchanged for gyms without Meta.
- [ ] **Step 5:** Report files changed.

### Task 7: Data deletion callback and status page

**Files:**
- Create: `src/app/api/meta/data-deletion/route.ts`, `src/app/meta/deletion/page.tsx`, `src/server/services/marketing/meta/deletion.ts`
- Test: `tests/integration/meta-deletion.test.ts`

**Interfaces — Produces:** `recordDeletionRequest(signedRequest: string) → { url: string; confirmationCode: string }` — `parseSignedRequest`; invalid → `UnauthenticatedError`; code = 12 random base32 chars; `userHash` = HMAC-SHA256(key derived from `AUTH_SECRET`, user_id) hex; `app_meta_deletion_record`; url `${APP_URL}/meta/deletion?code=<code>`. Route: POST `application/x-www-form-urlencoded` field `signed_request` → JSON `{ url, confirmation_code }`; 401 when invalid; 503 when not configured. Page: public, shows "Request <code> received on <date>" when the code exists (lookup through `app_meta_deletion_lookup(code) RETURNS timestamptz`, add to the Task 2 migration's follow-up migration `20261213120100_meta_deletion_lookup`), explains GymPilot keeps no Facebook profile data and gyms disconnect in Marketing → Meta ads.

- [ ] **Step 1: Failing tests:** valid signed request → code + url, row stored with hash (not the raw id); bad signature → throws; lookup of the code returns its date; unknown code → null.
- [ ] **Step 2:** `npx vitest run tests/integration/meta-deletion.test.ts` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Report files changed.

### Task 8: Browser test, docs, full verification

**Files:**
- Create: `tests/e2e/marketing-meta.spec.ts`
- Modify: `docs/MARKETING_META.md` (status: built), `docs/MARKETING.md` (status line points to part 2), `README.md` (section "Marketing part 2: Meta connect": what it does, env vars, how to test with Meta's Lead Ads Testing Tool, the polling safety net works without a public URL), `docs/DEPLOYMENT.md` (META_* env, webhook URL, redirect URI, privacy/terms/data-deletion URLs, link to the approval guide artifact)

- [ ] **Step 1:** e2e (Playwright, seeded test DB; insert a CONNECTED `MetaConnection` for iron-temple with the owner DB, spend rows and one Meta lead with a sent `lead` event): owner opens Marketing → Meta ads → sees Page name and "Connected"; Overview shows "Ad spend" and the campaign row; the lead page shows "Facebook lead ad" and "Sent to Meta"; `POST /api/meta/webhook` without signature → 401 (when META_* set for the e2e server; otherwise 503 — assert either, and the page states accordingly); `/privacy` loads logged out.
- [ ] **Step 2:** `npx playwright test tests/e2e/marketing-meta.spec.ts` → FAIL before the seed/UI exist, PASS after.
- [ ] **Step 3:** Docs.
- [ ] **Step 4:** Full: `npm run db:migrate`, `npm run typecheck`, `npm run lint`, `npx vitest run` (from `C:/superkalai/crm-admin-portal`), `npm run openapi:generate` only if the mobile contract changed (it shouldn't), build with `NEXT_DIST_DIR=.next-buildcheck`, both marketing e2e specs.
- [ ] **Step 5:** Report files changed and how to test.

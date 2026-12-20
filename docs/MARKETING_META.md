# Marketing part 2: Meta connect

A gym connects its Facebook Page and ad account once. Leads from its Facebook and Instagram
lead ads then land on the Leads board by themselves. Every stage they reach is sent back to Meta
(Conversions API for CRM), so Meta optimises the ads for people who actually join. The marketing
overview shows ad spend next to real joins and revenue.

Part 1 (leads, trials, automatic tracking, join page) is in [MARKETING.md](MARKETING.md); this
part builds on it and changes none of its rules.

**Status:** design approved 2026-12-13 (flow: https://claude.ai/artifact/REjPmGdFz2HwLGKV4HkBXB); built 2026-12-19.
Getting the Meta app approved: https://claude.ai/artifact/VS42JP9yGZF1tMeeQobcFS.
Meta approval steps for the platform owner: https://claude.ai/artifact/VS42JP9yGZF1tMeeQobcFS.

## Why

Gym owners already pay for Facebook/Instagram ads but can't see which ads bring members, and
leads sit in Meta's Leads Center where nobody calls them. Part 2 puts those leads in front of
the front desk within seconds and closes the loop: spend → leads → trials → joins → revenue.

## Goals

- A gym owner connects in under two minutes, with no Meta developer knowledge.
- Every Meta lead-ad lead becomes a GymPilot lead automatically, without duplicates, even when a
  webhook is missed or the server is down for a while.
- Lead stages flow back to Meta automatically, reliably (outbox with retries), with no personal
  data sent beyond Meta's own lead ID.
- The overview shows spend, cost per lead, cost per join and revenue ÷ spend, per campaign.
- Everything is testable before Meta's App Review passes (development mode + test leads), and the
  dev machine works without a public URL (the polling safety net picks leads up).

## Non-goals

- Creating or editing ads in GymPilot (`ads_management`): part 3.
- Google Ads, TikTok, other networks.
- Several Pages or ad accounts per gym, or routing one Page's leads to several gyms (decided
  2026-12-13: one Page + one ad account per gym; routing by form later if customers need it).
- Sending website join-form leads to Meta (Meta's CRM optimisation is for instant-form leads only).
- Currency conversion of ad spend.

## Anti-goals

- A slow or failing Meta must never slow or break a GymPilot page: Meta calls happen only in the
  connect flow, in `after()` work, and in the jobs worker — never while rendering a page.
- No secrets leak: tokens are encrypted at rest, never sent to the browser, never logged; the
  app secret lives only in the server's `.env`.
- No fake numbers: spend is Meta's; leads, trials, joins and revenue are GymPilot's own, matched by
  campaign ID. Test leads never count.
- No duplicate leads from Meta retries, webhook + poll overlap, or the connect-time import.

## Decisions

1. **One connection per gym** (`MetaConnection`, unique `gymId`): Page (id, name, encrypted Page
   token), Instagram account (id, username, optional), ad account (id, name, currency, optional),
   dataset (id, optional), the business token (encrypted), status `CONNECTED | NEEDS_RECONNECT |
   DISCONNECTED`, last error, who connected it and when, last lead / last poll / last spend sync
   times, and `importFrom` (set at connect; cleared when the import is done).

2. **Connect flow (Facebook Login for Business, server-side redirect, no Meta JS SDK).**
   - "Connect" is a plain link to `GET /api/g/{gym}/marketing/meta/connect`, which checks
     `marketing.manage` and the plan flag, stores a one-time `state` (random, 10 minutes, tied to
     gym + user, in a signed httpOnly cookie) and redirects to Meta's dialog with `config_id`.
   - Meta returns to `GET /api/meta/callback?code&state`. The callback checks state, exchanges
     the code for the business (system-user) token, lists the granted Pages (with Page tokens),
     ad accounts and datasets, and stores them as a *pending* choice (encrypted, 30 minutes).
   - The confirm page `/g/{gym}/marketing/meta/confirm` shows the choices (preselected when only
     one of each). Saving subscribes the Page to `leadgen`, lists its lead forms, stores the
     connection and sets `importFrom` = 30 days ago (decided 2026-12-13). Audit-logged.
   - Reconnect = the same flow; Disconnect unsubscribes the Page (best effort), deletes both
     tokens, sets status `DISCONNECTED`, keeps leads and spend history. Audit-logged.

3. **Leads in.**
   - `GET /api/meta/webhook` answers Meta's verification (`hub.verify_token`).
   - `POST /api/meta/webhook` checks `X-Hub-Signature-256` (HMAC-SHA256 of the raw body with the
     app secret, constant-time compare) → 401 if missing or wrong; body capped at 256 KB. Each
     `leadgen` change is stored through the `SECURITY DEFINER` function
     `app_meta_webhook_store(page_id, leadgen_id, form_id, ad_id, created_time)`, which resolves
     the gym by Page ID and inserts a `MetaWebhookEvent` (unique per gym + leadgen ID; repeats do
     nothing). Unknown Pages are ignored. The route answers 200 at once, then processes the new
     events in `after()`.
   - Processing (shared by `after()`, the jobs worker and the import): fetch the lead from the
     Graph API with the Page token, map it, and create the lead through the `SECURITY DEFINER`
     function `app_meta_lead_create(...)`, which mirrors `app_join_form_submit`: checks the gym is
     active with the plan feature and the connection is CONNECTED, inserts the lead (source
     `FACEBOOK`/`INSTAGRAM` from Meta's `platform`, source detail = campaign name, Meta IDs, form
     answers), or — when an open lead has the phone — adds a `FORM_RESUBMITTED`-style history entry
     "Enquired again via Meta ad …"; it is idempotent on (gym, Meta lead ID). The event is marked
     DONE / SKIPPED / FAILED (attempts, last error, retry after 1, 5, 30 min, 2 h, 6 h; give up
     after 24 h).
   - **Mapping:** Meta's standard fields `full_name`/`first_name`/`last_name`, `phone_number`,
     `email`; questions whose key or label mentions goal / time are matched to the part 1 lists
     where an option matches, otherwise every unmatched answer goes into the lead's note
     ("Question: answer"). Consent = a custom disclaimer checkbox answered yes. A phone that isn't
     a valid mobile still creates the lead (phone kept as given, blind index of the normalised
     digits) with history "Check this number". No phone at all → event SKIPPED (no lead can be
     matched or called) and counted on the Meta tab.
   - Test leads (Meta's testing tool; see decision 14) are flagged `metaTest = true`: they appear on the board with a "Test"
     badge but are excluded from overview numbers and are never sent to Meta.
   - Alerts: the jobs run's existing "new lead" alert covers them (leads not yet notified).

4. **Safety net and import (jobs worker, owner role).** Every run: retry due events. Every hour
   per connection: list each lead form's leads since the newest seen (`filtering` by
   `time_created`), store each as an event, process. The connect-time import is the same poll
   with `since = importFrom`; leads that already exist are skipped by the idempotency key.
   Forms list refreshed at the same time.

5. **Stages out (Conversions API for CRM).**
   - A database trigger on `Lead` (insert, and update of `stage`) writes a `MetaConversionEvent`
     row when the lead has a Meta lead ID, is not a test, and the stage is one of NEW (`lead`),
     CONTACTED (`contacted`), TRIAL_BOOKED (`trial_booked`), TRIAL_VISITED (`trial_visited`),
     JOINED (`joined`, value = joined amount, currency = gym currency). One row per lead + event
     name (unique); moving back and forth never sends a stage twice. LOST, reopen and voids send
     nothing (Meta has no undo). The trigger function is `SECURITY DEFINER` so it works from every
     context (staff, fingerprint device, join page).
   - The jobs worker sends due rows in batches per dataset: `event_name`, `event_time` (the stage
     time), `action_source: system_generated`, `user_data.lead_id`, `custom_data.event_source:
     crm`, `custom_data.lead_event_source: GymPilot` (+ `value`, `currency` for joined). Retries with
     backoff; events older than 6 days are marked EXPIRED. No dataset on the connection → rows wait
     (shown as "Choose a dataset to send stages to Meta").
   - The lead page shows "sent to Meta ✓" on each history entry whose stage was sent.

6. **Spend.** Nightly (first run after 02:00 gym time) and on "Refresh" (marketing.manage, at
   most once per 10 minutes): the ad account's insights at ad level, daily, for the last 7 days
   (re-pulled, replacing those days), fields spend, impressions, clicks, Meta's lead count, IDs
   and names of ad / ad set / campaign, account currency. Stored in `MetaAdSpendDaily`
   (unique gym + date + ad). Money stored in minor units of the ad account currency.

7. **Overview.** For the selected period: ad spend, cost per lead, cost per join, revenue ÷ spend
   (only with `dashboard.financials`), a funnel for Meta leads (leads → contacted+ → trial visited
   → joined) and a per-campaign table (spend, leads, trial visits, joins, cost per join, revenue).
   Leads are attributed by `metaCampaignId`; campaigns with spend but no leads still show. When the
   ad account currency differs from the gym's, money columns show the ad currency and a note.

8. **Failures.** A Meta call answering "token invalid / permission revoked / Page not accessible"
   (OAuth error codes 190, 10, 200-range) sets `NEEDS_RECONNECT` with the reason, creates one
   alert for owners and managers (`META_RECONNECT`), and shows a banner on the marketing pages.
   Processing and sending pause for that gym until reconnect; events keep queueing (and expire
   per their rules).

9. **Plan flag and permissions.** Same plan flag as part 1 (`featureMarketing`). Connect,
   disconnect, refresh, confirm: `marketing.manage`. The Meta tab's status is visible with
   `leads.view`; money needs `dashboard.financials`. Plan flag off → webhook events for the gym
   are stored as SKIPPED, jobs skip it, the connection is kept.

10. **Meta's data-deletion callback** `POST /api/meta/data-deletion` (signed request, verified with
    the app secret). GymPilot stores no Facebook profile data about the person who connects (only the
    gym's Page, ad account and business tokens, owned by the gym), so the callback records the
    request (a hash of the app-scoped user ID, a confirmation code, the time) and answers
    `{ url, confirmation_code }`; `/meta/deletion?code=` says what GymPilot holds (nothing personal)
    and how a gym disconnects. Lead data belongs to the gym (the data controller) and is deleted
    through the gym's own lead deletion.

11. **Public legal pages** `/privacy` and `/terms` (no login), and the deletion status page, written
    for GymPilot as operated by the platform owner. Company details come from one file the owner
    edits. The text must be reviewed by the owner before going live.

12. **Platform settings.** `META_APP_ID`, `META_APP_SECRET`, `META_LOGIN_CONFIG_ID`,
    `META_WEBHOOK_VERIFY_TOKEN`, `META_GRAPH_VERSION` (default `v25.0`): all or none; without them
    the Meta tab says "Meta connect isn't set up on this server" and the webhook answers 503. The
    platform admin's gyms list shows each gym's Meta status.

13. **Security.** Tokens use the existing field encryption (`encryptField`, record-bound). The
    webhook and data-deletion endpoints are public but signed; all other routes need a session and
    the gym permission. Graph calls have a 15 s timeout, never follow redirects to other hosts, and
    log only status codes and Meta error codes (never tokens, never lead answers).

14. **Answers to the builder review** (my calls, 2026-12-13).
    - *Tokens:* the Login for Business configuration issues a system-user token with expiry
      "Never" (the setup guide says so); Page tokens fetched with it don't expire either. No
      refresh job. Revocation is caught by decision 8.
    - *Web process without a gym context:* processing in `after()` uses only `SECURITY DEFINER`
      functions, each doing one narrow thing: `app_meta_webhook_store` (store events, return their
      IDs), `app_meta_event_claim(event_id)` (mark it PROCESSING, return gym ID, timezone, Page
      ID, connection ID and the encrypted Page token, only while the gym is active, has the plan
      feature and is CONNECTED), `app_meta_lead_create(...)` (create or match the lead and mark
      the event DONE/SKIPPED in one go), `app_meta_event_fail(event_id, error, needs_reconnect)`
      (schedule the retry; optionally set NEEDS_RECONNECT). The jobs worker (owner role) calls the
      same functions, so there is one code path. The data-deletion callback records its request
      through `app_meta_deletion_record(user_hash, code)`.
    - *Imported and fresh Meta leads:* `createdAt` = Meta's `created_time` (so periods and cost
      per lead are right). Imported leads (from the connect-time import only) are created
      already-notified (`newNotifiedAt` set) so the front desk isn't flooded; they still show on
      the board. The trigger's `lead` event uses `event_time` = `createdAt`; stage events older
      than 6 days are inserted as EXPIRED and never sent.
    - *Test leads:* Meta's Lead Ads Testing Tool fills every answer with
      `<test lead: dummy data for …>`. Any answer starting with `<test lead` marks `metaTest`.
    - *Stage times and values:* CONTACTED / TRIAL_BOOKED / TRIAL_VISITED use the time of the
      stage change (`now()` in the trigger; `trialVisitedAt` when set); JOINED uses `joinedAt` and
      `joinedAmountMinor`, which part 1 writes in the same update as the stage.
    - *Dataset:* chosen from existing datasets (listed from the ad account and the business); none
      → the Meta tab explains how to create one in Events Manager and offers "Look again". GymPilot
      never creates datasets (no `ads_management`).
    - *Data deletion:* see decision 10 (record and confirm; nothing personal is stored).
    - *Currency:* each joined event carries the gym's currency code; Meta converts as needed.

## Data

- `MetaConnection` (1 per gym), `MetaLeadForm` (forms per connection: id, name, status, newest lead
  time seen), `MetaWebhookEvent` (gym, leadgen ID, form, ad, received, status, attempts, next try,
  last error, lead ID), `MetaConversionEvent` (gym, lead, event name, event time, value, status,
  attempts, next try, sent at, last error), `MetaAdSpendDaily`, `MetaDeletionRequest` (platform
  table).
- `Lead` gains `metaLeadId` (unique per gym), `metaFormId`, `metaAdId`, `metaAdsetId`,
  `metaCampaignId`, `metaCampaignName`, `metaPlatform`, `metaTest`, and `createdVia` gains `META`.
- Tenant tables get the standard tenant policies (read: gym access; write: staff); the webhook and
  lead functions are `SECURITY DEFINER` like the join page's; the jobs worker uses the owner role.

## Screens

- **Marketing → Meta ads** (`/g/{gym}/marketing/meta`): not configured / not connected (Connect
  button and what is shared) / connected (Page, Instagram, ad account + currency, dataset, forms,
  last lead, last spend sync + Refresh, stage events sent / waiting / failed this week, Reconnect,
  Disconnect) / needs reconnecting (reason + Reconnect).
- **Confirm connection** (`/g/{gym}/marketing/meta/confirm`): pick Page, ad account, dataset.
- **Overview**: spend cards, Meta funnel, campaign table (above the part 1 source table).
- **Lead page**: "Facebook/Instagram lead ad" badge, campaign and ad, form answers (in the note),
  "Test" badge, "sent to Meta" marks.
- **Board/list**: the source chip already shows Facebook/Instagram; test leads show "Test".
- **Admin → Gyms**: a Meta column.
- **Public**: `/privacy`, `/terms`, `/meta/deletion`.

## Approaches considered

- **Store-then-process with `SECURITY DEFINER` functions, `after()` for speed, jobs worker for
  retries, polling and sending (chosen).** Fast, survives outages, fits the join page and
  `/iclock` patterns, and the webhook never holds Meta's request open.
- *Process inside the webhook request.* Simpler, but a slow Graph call delays the answer and Meta
  retries/disables slow endpoints; a crash mid-way loses the lead. Rejected.
- *Owner-role DB client in the web process.* Would skip the functions, but breaks the rule that
  web requests never bypass RLS. Rejected.
- *Hook every stage change in TypeScript for the outbox.* Five call sites and device context;
  a trigger catches all of them, including future ones. Rejected in favour of the trigger.

## Left to the builder

- Exact column names, indexes, function signatures, the retry table, and how the Graph client is
  faked in tests (a small interface with a fetch implementation and an in-memory fake).
- Wording of the legal pages (flagged for the owner's review).
- Tests in the existing style: unit (signature check, mapping, backoff, money), integration
  (functions + RLS, idempotency, trigger, sender, spend, failures, plan flag), one browser flow
  (connect with the fake Graph → webhook → lead on the board → stage sent).

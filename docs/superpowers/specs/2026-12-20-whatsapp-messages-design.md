# WhatsApp automatic messages (Marketing part 3)

## Intent
Gym owners want their clients to get routine WhatsApp messages without anyone at the desk
typing them: a welcome when someone joins, a reminder before the membership ends, a nudge
after it ends, and a receipt when they pay. The messages must come **from the gym's own
WhatsApp Business number**, with the gym's name. AATRALX (GymPilot) never messages clients itself,
and never pays for or resells messages.

Owner-facing guide (draft, to be updated from this design):



## Decisions (made with the product owner, 2026-12-20)
- Each gym connects its own WhatsApp Business number to GymPilot (WhatsApp Cloud API,
  Embedded Signup, AATRALX as Tech Provider). Meta bills the gym directly.
- First version sends four messages: **welcome**, **membership expiring** (X days before,
  owner sets X, default 3), **membership expired**, **payment received**.
- The owner switches each message on or off and edits its wording.
- Sending goes through a queue that the jobs worker sends (option A below).
- A **usage view** (messages per kind, and Meta's reported cost) is in the first version.
- WhatsApp is its own connection, separate from the Meta lead-ads connection.

## Goals
- A gym can connect, switch messages on, and have clients receive them, with no AATRALX involvement.
- No message is sent twice; no message is silently lost (each has a visible status).
- A gym with a payment, token or template problem sees it in GymPilot and knows what to do.

## Non-goals (first version)
- A WhatsApp inbox or replying to clients from GymPilot (incoming messages are only read for STOP).
- Promotions or broadcasts (marketing-category messages).
- Trial, PT, class and birthday reminders (second round).
- AATRALX paying Meta and billing gyms (needs Solution Partner status).
- More than one number per gym; languages other than English.

## Anti-goals
- A client receiving the same message twice, or a message at 2 am.
- Messaging a client who did not agree, or who replied STOP.
- A WhatsApp failure making "Add member" or "Record payment" slow or fail.

## Constraints from Meta (checked 2026-12-20)
- Embedded Signup **v4** is the only version (v2/v3 deprecated 2026-10-15). It is launched with the
  Facebook JavaScript SDK: `FB.login(cb, { config_id, response_type: 'code',
  override_default_response_type: true, extras: { setup: {} } })`. The WABA, phone number and
  business ids arrive by a `window` `message` event of type `WA_EMBEDDED_SIGNUP`
  (`event`: `FINISH`, `FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING`, `CANCEL`, `ERROR`); the code arrives in
  the `FB.login` callback and lives 5 minutes.
- The launching page's domain must be listed in the app's allowed domains (HTTPS). Wildcards are
  not relied on, so the popup is launched from the main host, `gympilot.aatralx.com`.
- After signup, server-to-server: `GET /oauth/access_token` (client_id, client_secret, code; no
  redirect_uri) → business token; `POST /<WABA_ID>/subscribed_apps`; `POST /<PHONE_NUMBER_ID>/register`
  with a 6-digit PIN (skipped for WhatsApp Business app numbers, "coexistence").
- The customer must add a payment method to their account in WhatsApp Manager, or nothing sends.
- Real gyms can onboard only after **App Review (advanced access)** for `whatsapp_business_management`
  and `whatsapp_business_messaging`, Tech Provider status and business verification. In development
  mode only app admins/developers/testers can complete the flow. Limit: 10 new accounts per 7 days
  until access verification (then 200).
- Unpublished apps get no real webhooks: everything that depends on webhooks also has a poll.
- Per-message pricing; templates are categorised by Meta (UTILITY / MARKETING) and Meta may
  re-categorise. `pricing_analytics` on the WABA gives approximate COST and VOLUME per day and
  category, in the account's currency (not available for shared credit lines; not our case).
- Error 131042 = payment eligibility problem (no payment method, dues, tax info); can also be transient.
- Indian accounts must bill in INR from 2027-01-01.

Sources: Meta developer docs — embedded-signup/overview, embedded-signup/implementation,
embedded-signup/onboarding-customers-as-a-tech-provider, whatsapp/pricing, whatsapp/analytics,
whatsapp/support/error-codes (developers.facebook.com/documentation/business-messaging/whatsapp/…).

## Approaches considered
- **A. Queue + jobs worker (chosen).** Triggers write a message row in the same database
  transaction; the jobs worker (already running every minute under PM2) sends, retries and records
  status. Same pattern as the Meta Conversions API outbox. Saving never waits on Meta.
- B. Send inside the request. Faster by a minute, but Meta's latency and failures leak into saves,
  failures are lost, and expiring/expired still need the worker — two sending paths.
- C. A BSP (Interakt, WATI…). Extra monthly fee per gym and a dependency; rejected.

## Design

### Data (new tables, all gym-scoped with RLS like the Meta tables)
- `WhatsAppConnection` (one per gym, `phoneNumberId` unique across gyms): status
  `CONNECTED | PAYMENT_NEEDED | NEEDS_RECONNECT | DISCONNECTED`, status reason and time;
  `businessId`, `wabaId`, `phoneNumberId`, display number, verified name, quality rating, messaging
  limit tier, currency; `coexistence` flag; business token and registration PIN **encrypted,
  record-bound** (like `metaTokens`); connected by/at; last usage sync; last health poll.
- `WhatsAppTemplate` (one row per gym per kind; kinds `WELCOME | EXPIRING | EXPIRED | PAYMENT`):
  `enabled`; `daysBefore` (EXPIRING only, 1–14, default 3); the **live version** (Meta template name,
  id, body, category) and an optional **pending version** (name, id, body, status
  `PENDING | REJECTED`, reject reason, submitted at).
- `WhatsAppMessage` (the outbox): gym, member, kind, `dedupeKey` (unique per gym), template name used,
  parameters (encrypted), status `QUEUED | SENDING | SENT | DELIVERED | READ | FAILED | CANCELLED |
  EXPIRED`, Meta message id, attempts, next try, error code and text, created/sent/delivered/read
  times, `notAfter` (when a waiting message is dropped).
- `WhatsAppUsageDaily`: gym, date, category, volume, cost (minor units), currency — from
  `pricing_analytics`.
- `Member`: `whatsappOptIn` (default false), opt-in time, by whom and source (`STAFF | BULK | JOIN_FORM`), opt-out time and
  source (`STAFF | STOP_REPLY`).
- `NotificationType`: `WHATSAPP_ATTENTION` (payment needed, reconnect needed, wording rejected).

### Connecting
1. Gym page **Marketing → WhatsApp** → **Connect WhatsApp** goes to
   `gympilot.aatralx.com/meta/whatsapp?gym=<slug>` (`/meta` is already a shared path). That page
   requires the shared session and `marketing.manage` on that gym, loads the Facebook SDK (CSP widened
   for this page only), and runs `FB.login` with `META_WA_CONFIG_ID`.
2. It collects the `WA_EMBEDDED_SIGNUP` message (ids + whether it was a Business-app number) and the
   code, and posts them to `POST /api/g/<slug>/whatsapp/connect` (same-origin checked).
3. Server: exchange the code; confirm the token sees that WABA and phone number (reject otherwise);
   refuse a phone number already connected to another gym; subscribe the app to the WABA; register
   the number with a random PIN unless coexistence; read display number, verified name, quality,
   currency; store the connection; **submit the four default templates** (all switched off) so they
   are usually approved by the time the owner switches them on. Audit-logged.
4. Back on the gym's subdomain, the page shows **Connected**, a setup checklist (add payment method —
   a link to WhatsApp Manager; switch on messages; tick consent for existing clients), and the four
   messages.
- **Reconnect** replaces the token and keeps templates and settings. **Disconnect** cancels queued
  messages, unsubscribes the app, deletes the token and PIN, and keeps history. Templates stay in the
  gym's WhatsApp account (they belong to the gym); a later connect to the same account reuses them by name.

### Messages and wording
| Kind | Trigger | Placeholders | Default wording |
| --- | --- | --- | --- |
| WELCOME | A member is created (not a trial visitor), or a trial visitor becomes a member | `{name}`, `{gym}` | Hi {name}, welcome to {gym}! We're glad to have you. See you at the gym! |
| EXPIRING | The jobs worker, `daysBefore` days before an active membership's end, if the member has no membership starting after it | `{name}`, `{gym}`, `{plan}`, `{end_date}` | Hi {name}, your {plan} membership at {gym} ends on {end_date}. Please renew at the front desk to keep training without a break. |
| EXPIRED | The jobs worker, the day after an active membership's end date, same "not renewed" rule | `{name}`, `{gym}`, `{plan}`, `{end_date}` | Hi {name}, your {plan} membership at {gym} ended on {end_date}. We'd love to see you back, renew at the front desk anytime. |
| PAYMENT | A payment is recorded | `{name}`, `{gym}`, `{amount}`, `{paid_on}` | Hi {name}, we received {amount} at {gym} on {paid_on}. Thank you! |

- Welcome carries no plan or date: members are usually created before a plan is sold.
- Payment carries no end date: a payment may not be for a membership.
- Templates are UTILITY, English, with **named parameters**; GymPilot names them
  `gp_<kind>_<n>` (n increases per version) and gives Meta example values.
- **Editing creates a new template version** rather than editing the approved one. The live version
  keeps sending until the new one is approved; then the new one becomes live and the old template is
  deleted from Meta. One pending version per message at a time. This avoids Meta's limits on editing
  approved templates and any gap in sending.
- If Meta approves a version as MARKETING (re-categorised), it still goes live, and the page shows
  "Meta counts this as marketing (higher price)". The editor warns before submitting wording with
  offer words (offer, discount, %, free, sale, cashback).
- Template status comes from the `message_template_status_update` webhook, and from a poll every
  10 minutes of pending versions (needed while the app is unpublished).
- Placeholder values: `{gym}` = gym name; dates in the gym's format and timezone; `{amount}` with the
  currency symbol; `{plan}` = plan name. Empty values become a dash (Meta rejects empty parameters).

### Queueing (who gets what, once)
- A message is queued only if: the gym's connection exists and is not DISCONNECTED; the kind is
  enabled and has a live version; the member has a phone number, `whatsappOptIn`, no opt-out, and is
  not deleted or a trial visitor.
- WELCOME and PAYMENT are queued **in the same transaction** as the member or payment save. EXPIRING
  and EXPIRED are queued by the jobs worker once per day per gym, from 09:00 gym time.
- Which memberships: status ACTIVE, plan type MONTHLY, QUARTERLY, YEARLY or CLASS_PACK (the built-in
  TRIAL plan never); FROZEN and CANCELLED are skipped. The stored end date is used, so a freeze that moves
  it produces a new key.
- Which payments: every COMPLETED payment above zero, from both places payments are created
  (`billing/payments.ts`, `billing/shared.ts`), one message per payment — each instalment gets its own.
  A partial refund does not cancel it.
- `dedupeKey`: `welcome:<memberId>`, `payment:<paymentId>`,
  `expiring:<membershipId>:<endDate>`, `expired:<membershipId>:<endDate>`. A changed end date is a new
  key; the old queued message is cancelled.
- A payment voided or refunded in full before sending cancels its message. A renewal cancels queued
  EXPIRING/EXPIRED messages for the old membership.
- `notAfter`: welcome and payment 48 hours; expiring the membership's end date; expired 3 days.

### Sending (jobs worker, every minute)
- Picks QUEUED messages that are due, at most 50 per gym per run, for CONNECTED gyms only.
- Quiet hours, gym time: EXPIRING and EXPIRED are sent only between 09:00 and 20:00; WELCOME and
  PAYMENT are sent straight away between 08:00 and 21:00, and otherwise held until 08:00.
- Re-checks the queueing rules at send time (consent may have changed); if they fail → CANCELLED
  with the reason.
- **At most once:** the row is marked SENDING before calling Meta. A row stuck in SENDING for 10
  minutes becomes FAILED ("unknown result") rather than being retried — a missed message is better than
  a duplicate.
- Phone numbers are sent in E.164 using the existing phone normalisation (India default).
- Errors (exact codes to be confirmed by the builder against Meta's error-code page):
  - payment eligibility (131042): connection → PAYMENT_NEEDED, owner notified, the gym's queue pauses
    and is retried every 30 minutes; messages past `notAfter` → EXPIRED.
  - invalid or expired token (190 and the OAuth family): connection → NEEDS_RECONNECT, owner
    notified, queue paused.
  - rate limits (130429, 131056, 80007): retry later with backoff.
  - recipient not reachable on WhatsApp (131026) and invalid parameter/number errors: FAILED, no retry.
  - template paused/disabled/missing: FAILED, the template row is refreshed from Meta and the owner
    notified.
  - network and 5xx: retry with backoff until `notAfter`, then FAILED.
- A successful send from a PAYMENT_NEEDED gym returns the connection to CONNECTED.

### Webhook `/api/whatsapp/webhook` (main host)
- GET verification with the existing `META_WEBHOOK_VERIFY_TOKEN`; POST checked with
  `X-Hub-Signature-256` and the app secret; unknown WABA/phone ids ignored; always 200 quickly.
- `messages` field: **statuses** update the outbox row by Meta message id (sent → delivered → read,
  never backwards; failed with its error); **incoming text** that is exactly STOP / UNSUBSCRIBE /
  STOP ALL (case-insensitive, trimmed) opts the member out (matched by phone blind index in that gym)
  and cancels their queued messages. Other incoming messages are ignored (no inbox yet).
- `message_template_status_update` and template category updates → template rows.
- `account_update`, `phone_number_quality_update`, `phone_number_name_update` → connection fields;
  account removed or app access removed → NEEDS_RECONNECT.
- An hourly health poll reads the phone number's quality, name status and limit (dev mode has no webhooks).

### Usage view (on the WhatsApp page)
- This month and last month: messages per kind with counts sent / delivered / read / failed (from
  the outbox), and **Meta's approximate cost** per category and total (from `WhatsAppUsageDaily`),
  labelled "approximate — Meta's invoice is final".
- `pricing_analytics` synced nightly per connected gym (DAILY granularity, last 35 days) and on
  request from the page at most every 10 minutes.

### Consent
- Member form and member page: a **WhatsApp updates** tick ("The client agreed to receive WhatsApp
  messages from the gym"), off by default, recorded with who and when (audit log).
- **Bulk for existing members** (decided 2026-12-20): the WhatsApp page has "Mark all current members as
  agreed". The owner confirms in a dialog that they have their clients' agreement; it sets
  `whatsappOptIn` on every current (non-deleted, non-trial) member without an opt-out, records one audit
  entry with the count, and never overrides a STOP. `marketing.manage` only.
- **Join page** (decided 2026-12-20): the public join form gets an optional tick "Send me updates from
  {gym} on WhatsApp", stored on the lead/trial visitor and carried to `whatsappOptIn` when they become a
  member (source `JOIN_FORM`), so their welcome goes out automatically.
- Member page shows the client's WhatsApp messages (kind, wording sent, status, time) and an opt-out
  note when they replied STOP. Staff can switch it back on only if the client asks.

### Permissions and plans
- WhatsApp page: `leads.view` to see (as the Meta ads tab), `marketing.manage` to connect, switch, edit wording.
- Consent tick: `members.edit`; bulk consent: `marketing.manage`. Member's message list: `members.view`.
- Only gyms whose plan includes marketing (existing `assertMarketing`).
- Support-access sessions are read-only, as elsewhere.

### Configuration
- New env `META_WA_CONFIG_ID` (the "GymPilot WhatsApp connect" configuration, 1158085773794405 in
  production). WhatsApp is enabled when it and the existing `META_APP_ID`, `META_APP_SECRET`,
  `META_WEBHOOK_VERIFY_TOKEN` are set; otherwise the page says WhatsApp isn't set up on this server.
- Meta app: add `gympilot.aatralx.com` to the JS SDK allowed domains; WhatsApp webhook URL
  `https://gympilot.aatralx.com/api/whatsapp/webhook`, fields `messages`,
  `message_template_status_update`, `account_update`, `phone_number_quality_update`,
  `phone_number_name_update`.

### Security and privacy
- Tokens, PINs and message parameters encrypted and record-bound; never sent to the browser.
- Logs carry counts and ids, never phone numbers or names.
- The connect endpoint checks the session, the gym permission and same-origin; the code is used once.

## Testing
- A fake Graph client (as for lead ads) for: connect (happy path, wrong WABA, number on another gym,
  coexistence), template lifecycle (new version pending → approved → old deleted; rejected),
  every queueing rule and dedupe key, quiet hours, at-most-once, each error class, webhook signature,
  status ordering, STOP opt-out, usage sync.
- Real-API check by hand with the developer's own test WhatsApp account before App Review.

## Rollout
1. Build and deploy; connect the developer's test account; send real messages to test phones.
2. Record the screencast; submit App Review for both WhatsApp permissions; finish business
   verification and Tech Provider access.
3. After approval, publish the app; webhooks start; open the feature to gyms.

## Left to the builder
Page layout and copy details; exact Meta error-code mapping; CSP details for the connect page;
how the outbox code is split between files; test layout; doc updates (`docs/MARKETING.md`,
`docs/DEPLOYMENT.md`, the owner guide).

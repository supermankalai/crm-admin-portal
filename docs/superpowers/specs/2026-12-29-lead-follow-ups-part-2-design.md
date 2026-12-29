# Lead follow-ups Part 2: automatic WhatsApp to enquiries and trials

Design canvas: https://claude.ai/artifact/7pFPJ9nnTJucZk5wPnxkuB (reply handling and consent rules
approved by the user, 2026-12-29). Builds on Part 1 (`2026-12-27-lead-follow-ups-design.md`) and on
the WhatsApp messages design (`2026-12-20-whatsapp-messages-design.md`); read both first.

## Why

When an enquiry comes in today, nothing reaches the person until someone at the desk finds time to
call. Part 1 gave staff a Follow-ups list in the app. Part 2 lets the gym's own WhatsApp number answer
first, remind them twice, and look after free-trial visitors, so staff only see a lead on Follow-ups
when a person really needs to call: they replied, they went quiet after three messages, or WhatsApp
couldn't reach them.

What the user said: "We have Add enquiry, but no automatic first message. That was planned as
follow-ups part 2." From Part 1: "auto whatsapp message sent analum, whatsapp message sent mark
panniru, sales manuall um call panni pesuvanga".

## Decisions (with the user, 2026-12-29)

1. **Replies.** GymPilot keeps only the time of a reply, never its text. A reply stops the lead's
   reminders and puts them on Follow-ups as "Replied on WhatsApp", due now. Staff read the reply in
   the gym's WhatsApp Business app (the "coexistence" connection the connect screen already
   supports). A WhatsApp inbox inside GymPilot stays a separate, later decision.
2. **Consent.** A lead gets these messages only if they agreed: the join page's WhatsApp tick
   (reworded to cover the enquiry too), a new "Agreed to get WhatsApp messages" tick on Add enquiry
   and Edit lead, and a WhatsApp consent question on Meta lead forms. Leads already in GymPilot get
   nothing until someone ticks it.
3. **How to build it: A, fixed steps on today's WhatsApp system.** This was my recommendation on the
   canvas, against B (owners build their own sequences) and C (SMS or email). The user approved the
   design without changing it.

## What exists today (the parts this touches)

- **Outbox.** `WhatsAppMessage` rows are queued and sent by the jobs worker every minute. It enforces
  quiet hours, sends at most once (SENDING, then FAILED after 10 minutes stuck), uses a unique
  `dedupeKey` per gym, re-checks eligibility at send time (`cannotMessage`) and handles Meta's error
  classes. **`memberId` is required**: the outbox can't address a lead today.
- **Templates.** `WhatsAppTemplate` holds one row per gym and `WaKind` (WELCOME, EXPIRING, EXPIRED,
  PAYMENT), with a switch, live and pending wording and Meta status. Editing submits a new version
  (`gp_<kind>_<n>`). Templates are submitted as UTILITY.
- **Webhook.** `keepOnlyNeeded` throws away every incoming message except STOP before storing. STOP
  opts out the **members** with that phone (`optOutByPhone`). Leads are never touched.
- **Leads.** Join-form leads are written by the SQL function behind `join-form.ts`, and Meta leads by
  `app_meta_lead_create` (`meta/process.ts`). Neither goes through `createLead`.
  - `Lead.whatsappUpdates` is the join page's tick. It is carried to `Member.whatsappOptIn` when the
    lead books a trial or joins (`optInFromLead`).
  - Meta leads set `marketingConsent` when any custom-disclaimer checkbox is ticked (`mapMetaLead`).
- **Trials** are whole days (`bookTrial`: start date plus `trialDays`, no time slot). Booking sets a
  follow-up for the trial day at 10:00. The first check-in moves the lead to Trial visited and
  **clears** the follow-up (`onCheckIn`, which also runs in device context with narrow database
  rights). The day after a trial ends, `leadAlerts` sets "Missed trial — call them" or "Trial
  ended — ask about joining".
- **Follow-ups list (Part 1).** It lists open leads that have a follow-up date, plus New leads with no
  date ("New enquiry", due from `createdAt`).
  - `lastContact` is the latest CALL, WHATSAPP or NOTE activity. The app parses its kind as exactly
    `CALL | WHATSAPP | NOTE`.
  - A follow-up falling due raises LEAD_FOLLOW_UP_DUE when `followUpNotifiedAt` is null.
- **Old phone apps.** The app's API parsing drops fields it doesn't know, and it doesn't parse lead
  activity kinds or WhatsApp kinds. New optional fields and new enum values are safe for old APKs, as
  long as `lastContact.kind` keeps its three values.

## Goals

1. Seven new automatic messages to leads, each with an on/off switch and wording the owner can edit,
   exactly like today's four.
2. An enquiry sequence (First reply, Reminder 1, Reminder 2) that ends in a call task, and stops by
   itself the moment a person is needed.
3. Trial messages: Trial booked, Trial is tomorrow, After the trial, Missed the trial.
4. Replies and STOP from leads are noticed. A reply puts the lead on Follow-ups at once.
5. Staff see what was sent and what comes next: on the web lead page, the WhatsApp page, the phone
   Follow-ups list and the owner's Dashboard card.

## Non-goals

- A WhatsApp inbox, reading or storing reply text, or replying from GymPilot.
- Owner-built sequences or delays, and any timing other than the fixed steps below.
- Members who stop coming, win-back, birthdays, PT and class reminders, offers to a whole group,
  Google lead forms.
- Starting messages for leads that already exist when this ships.

## Anti-goals

- A lead getting a reminder after they replied, booked a trial, joined, said STOP or were stopped by
  staff.
- The same message twice, or two enquiry sequences to one phone number.
- A lead nobody calls because WhatsApp was meant to handle them and didn't (failed, switched off,
  disconnected).
- Messages between 21:00 and 08:00 gym time, or a "today" message arriving the next morning.
- Sending to anyone who didn't agree.
- Add enquiry, booking a trial or a check-in getting slower or failing because of WhatsApp.

## The messages

All seven are new `WaKind` values with their own `WhatsAppTemplate` row. They are submitted to Meta,
switched off, when a gym connects; gyms already connected get them submitted on the first jobs run
after deploy. Placeholders: `{name}` (first name), `{gym}` (gym name), `{date}` (trial start, gym
date format).

| Kind | Name on screen | When | Dropped if not sent by | Default wording | Submitted as |
| --- | --- | --- | --- | --- | --- |
| LEAD_FIRST | First reply | Right away when the sequence starts | 24 hours after | Hi {name}, thanks for asking about {gym}! Your first workout here is free. Reply to this message and we will help you pick a day. | MARKETING |
| LEAD_REMINDER_1 | Reminder 1 | Day after First reply was sent, 10:00 | 21:00 that day | Hi {name}, still thinking about joining {gym}? Reply here with a day that suits you for your free trial. | MARKETING |
| LEAD_REMINDER_2 | Reminder 2 | 3 days after First reply was sent, 10:00 | 21:00 that day | Hi {name}, your free trial at {gym} is still waiting. Reply YES and our team will call you. | MARKETING |
| TRIAL_BOOKED | Trial booked | Right away when a trial is booked | 24 hours after, and never after 21:00 on the trial's first day | Hi {name}, your free trial at {gym} starts on {date}. Bring sports shoes, a towel and water. See you soon! | UTILITY |
| TRIAL_TOMORROW | Trial is tomorrow | 18:00 the day before the trial starts | 21:00 that day | Hi {name}, your free trial at {gym} is tomorrow. Just tell the front desk your name when you arrive. | UTILITY |
| TRIAL_AFTER | After the trial | 2 hours after the first trial check-in | 21:00 that day | Thanks for training with us today, {name}! Want to keep going at {gym}? Reply here and we will share the plans. | MARKETING |
| TRIAL_MISSED | Missed the trial | Day after the trial ends with no visit, 10:00 | 21:00 that day | We missed you at {gym}, {name}. No problem! Reply here and we will book a new day for your free trial. | MARKETING |

- **Quiet hours.** All seven are sent only between 08:00 and 21:00 gym time. Earlier sends wait for
  08:00. A message that can't go before its "dropped" time becomes EXPIRED, as today.
- **Category.** *(My call: submit honestly. Reminders, offers and "want to keep going" read as
  marketing to Meta, and submitting them as UTILITY only invites re-categorising.)* The page already
  shows "Meta counts this as marketing (higher price)". The offer-words warning in the editor still
  applies.
- **No catching up.** A message is queued only for an event that happened after that message was
  last switched on (new `WhatsAppTemplate.enabledAt`), and only inside its window. Switching a
  message on never sends to backlog. Leads that exist at deploy never start a sequence.
- **Dedupe keys.**
  - `lead-first:<leadId>`, `lead-r1:<leadId>`, `lead-r2:<leadId>`.
  - `trial-booked:<trialMembershipId>`, `trial-tomorrow:<trialMembershipId>:<startDate>`,
    `trial-after:<trialMembershipId>`, `trial-missed:<trialMembershipId>`.
  - A new trial (a new trial membership) gets new keys. A trial whose start date moves gets a new
    "tomorrow" key, and the old queued one is cancelled.

## The enquiry sequence

**Starts** (the jobs worker's planner, below, checks every minute) when all of these hold:
- the lead is NEW;
- it has WhatsApp consent and no opt-out;
- automatic messages aren't stopped for it;
- no staff CALL, WHATSAPP or NOTE has been logged on it;
- its consent time is within the last 24 hours and after First reply's `enabledAt`;
- the gym is connected and First reply is on with **approved live wording** (a version still waiting
  for Meta doesn't count; the sender always uses the live wording at send time, as today);
- no other lead in the gym with the same phone number has a running sequence, or had a First reply
  in the last 30 days.

Starting queues First reply and records the start on the lead. A lead that was ticked later (Edit
lead) starts then, if it is still NEW and untouched.

- **One sequence per phone.** The planner takes candidates oldest first and starts at most one per
  phone. A lead that loses never starts: it's a duplicate of one already being messaged. It follows
  Part 1's normal list rules, so it shows as "New enquiry". *(My call. Duplicates are rare: Add
  enquiry, the join page and Meta repeats already fold into the open lead.)*
- **Switching off and on.** Switching First reply off and on again moves `enabledAt`. Leads who
  agreed before that moment don't start. This is deliberate, from "no catching up".

**Steps.** Reminder 1 and Reminder 2 are scheduled from the **date First reply was actually sent**,
not from when the lead came in, so a late-night enquiry answered at 08:00 doesn't get Reminder 1 two
hours later. A reminder that is switched off is skipped. A reminder that expires counts as not sent,
and the next step keeps its own date.

**The call task.** Day F is the gym date First reply was sent. The call task's date depends on
which reminders are on when the plan is computed:

| Reminders on | Reminder 1 | Reminder 2 | Call task, 10:00 |
| --- | --- | --- | --- |
| Both | F+1 | F+3 | F+4 |
| Reminder 1 only | F+1 | | F+2 |
| Reminder 2 only | | F+3 | F+4 |
| Neither | | | F+1 |

An expired reminder keeps its date. At the call task the sequence finishes. If the lead has no
follow-up date, it is set to now with the note "No reply to N WhatsApp messages", where N is the
number actually sent (at least 1, because First reply was sent). A follow-up staff already set is
never replaced.

**First reply never sent.** If First reply expires, is cancelled at send time, or is switched off
before it goes, the sequence stops (reason FIRST_NOT_SENT) and no follow-up is set. The lead falls
back to Part 1's rules and shows on Follow-ups as "New enquiry", due from when it came in.

**Stops** at once, and nothing more is queued or sent for the enquiry, when:

| Stop reason | Notes |
| --- | --- |
| They reply | See Replies below. |
| A trial is booked | |
| A call is saved in the app as Talked or Busy | *(My call: Busy also means someone answered.)* |
| They join | |
| They are moved to Lost | |
| They send STOP, or consent is unticked | |
| Staff press "Stop automatic messages" | |
| WhatsApp can't reach them | First reply failed with "not on WhatsApp" or an invalid-number error. |
| The gym disconnects WhatsApp | |
| First reply is switched off before it was sent | |

- Calls logged on the web carry no outcome, so they don't stop it. Staff use "Stop automatic
  messages" there.
- When it stops because WhatsApp can't reach them, the follow-up is set to now: "WhatsApp didn't
  reach them — call them".
- For every other reason, the step that caused it sets its own follow-up (trial booking, the app's
  sheet, a reply), or the lead simply returns to Part 1's normal list rules.

**Follow-ups list while it runs.** A NEW lead with no follow-up date and a running sequence is **not**
listed as "New enquiry". WhatsApp is handling it, and it comes back by the call task, a reply or a
stop. This is a server change to `scopeWhere` / the due rule; the web "Follow-ups due" box follows
the same rule.

## Trial messages

They go to the lead's phone for a lead with WhatsApp consent, no opt-out, automatic messages not
stopped, and stage TRIAL_BOOKED (Trial booked, Trial is tomorrow, Missed the trial) or TRIAL_VISITED
(After the trial). They don't depend on the enquiry sequence.

- **Trial booked:** queued by the planner for trials booked (the TRIAL_BOOKED activity) after the
  kind's `enabledAt`.
- **Trial is tomorrow:** skipped if Trial booked was sent or queued less than 12 hours before 18:00
  that evening, or if the trial starts today.
- **After the trial:** only on the first check-in of the trial (`trialVisitedAt`). A check-in after
  19:00 means it can't go before 21:00, so it is dropped.
- **Missed the trial:** the same day and condition as `leadAlerts`' "Missed trial — call them", which
  keeps setting that follow-up as today.
- **New call task, "Came for the trial, not joined yet":** at 10:00 two days after the first trial
  check-in, if the lead is still TRIAL_VISITED, has no follow-up date, and the trial hasn't ended
  (once it ends, `leadAlerts`' "Trial ended — ask about joining" covers it). *(My call: this is a
  follow-up rule, not a message, so it applies to every gym with follow-ups, with or without
  WhatsApp. A check-in clears the follow-up today, and nothing reminds anyone until the trial ends.)*

## Replies

- `keepOnlyNeeded` also keeps, for each incoming message that isn't STOP, only `{ from, timestamp,
  reply: true }`. No text, name or media. The payload is cleared after processing, as today.
- Processing matches `from` by phone blind index to the gym's **open** leads that had an automatic
  message sent in the last 30 days. If several match, only the one messaged most recently counts
  *(my call: the reply answers the last message they got)*. For that lead:
  - set `waRepliedAt`;
  - stop the enquiry sequence (reason REPLIED) and cancel its queued **enquiry** messages;
  - log WHATSAPP_REPLY (automatic);
  - set the follow-up to now with the note "Replied on WhatsApp" and clear `followUpNotifiedAt`, so
    the existing follow-up-due notification fires.
- Trial messages keep going after a reply. *(My call: they're about a trial already booked with
  them. "ok thanks" to Trial booked shouldn't cancel the evening-before reminder. The reply still
  puts them on Follow-ups.)* The "Came for the trial" call task is skipped when the lead has a
  follow-up date, which a reply sets.
- *(My call: a reply moves an existing later follow-up earlier, because someone replying is the
  moment to act. An earlier or overdue follow-up stays, with its note.)*
- Several replies count once until staff save an outcome. Replies from numbers that match no such
  lead are ignored (no inbox).
- **Gyms not on coexistence** can't read replies anywhere. The phone and web show "Replied on
  WhatsApp — call them back" instead of "read it in the gym's WhatsApp".
- *(Builder: confirm that a coexistence number still delivers customers' incoming messages to the
  `messages` webhook, and that the business's own sends from the app (`smb_message_echoes`) are
  ignored.)*

## STOP

STOP (the existing stop words) from a phone now also:
- sets `whatsappUpdates = false` and `waOptOutAt` on every lead in the gym with that phone;
- stops their sequences (OPTED_OUT);
- cancels their queued lead messages.

This is as well as opting out members, as today.

## Consent

- **Join page.** The WhatsApp tick is reworded to "Send me WhatsApp messages from {gym} about my free
  trial and my membership (welcome, receipts, renewal reminders). Reply STOP to end them." The
  offers-and-news tick is unchanged.
- **Add enquiry and Edit lead** get "Agreed to get WhatsApp messages", off by default, with the hint
  "Ask them first. They get the First reply right away, and reminders if they don't answer." (The
  hint shows only when First reply is on and WhatsApp is connected.)
  - Unticking stops all automatic messages to the lead and cancels queued ones.
  - Ticking and unticking are audit-logged with who and when.
- **Meta lead forms.** A ticked custom-disclaimer checkbox, or a form answer (yes, true, checked),
  whose key or question contains "whatsapp" (case-insensitive) sets the WhatsApp agreement.
  `marketingConsent` keeps its current rule. `app_meta_lead_create` gains a parameter for it.
  *(Builder: check against real lead data what Meta sends for a custom disclaimer's checkbox key,
  and update the owner guide on how to add the question.)*
- **Recorded on the lead:** `whatsappUpdates` (kept as the flag), plus new `whatsappUpdatesAt`,
  `whatsappUpdatesSource` (JOIN_FORM, STAFF or META_FORM) and `whatsappUpdatesById`. The time is the
  sequence's start condition. When it carries to the member (`optInFromLead`), the source carries
  too. *(My call: a staff-ticked agreement carries like the join page's does; it's the same person
  agreeing to the gym's WhatsApp.)*
- **What counts as agreement for lead messages:** `whatsappUpdatesAt` is set. It is new, and the
  migration leaves it empty on every existing lead, so leads that exist at deploy get no lead
  messages of any kind (enquiry or trial) until staff tick the box (Decision 2).
  - Old join-form ticks keep `whatsappUpdates = true` and still carry to the member for membership
    messages, as today. Their wording never covered trial messages.
  - On Edit lead, the tick shows on only when `whatsappUpdatesAt` is set. For an old tick it adds
    "Ticked on the join page for membership updates only".
  - Ticking sets `whatsappUpdates`, `whatsappUpdatesAt`, the source and who. Unticking clears all
    four.
- **The new fields are separate from `consentAt`.** `consentAt` stays the time of
  `marketingConsent` (offers and news). A join-form or Meta lead's `whatsappUpdatesAt` is the time
  the lead row was created. Editing the WhatsApp tick never touches `consentAt` or
  `marketingConsent`.
- **STOP and agreement share one phone number.** *(My call, following the canvas's "STOP turns
  everything off for that phone number" and today's "switch back on only if the client asks".)*
  - A lead may be messaged only if its `whatsappUpdatesAt` is later than the latest opt-out recorded
    for that phone in the gym, on any lead (`waOptOutAt`) or member (`whatsappOptOutAt`).
  - So a fresh tick after an old STOP is honoured (that's the person asking again), and a STOP after
    the tick always wins.
  - A lead linked to a member (trial visitor) is judged by the lead's agreement plus this rule. The
    member's own `whatsappOptIn` governs member messages only.
  - `cannotMessage` checks this at queue time and again at send time.

## Staff stop on the lead page

"Stop automatic messages for {name}" sets `autoOffAt` and `autoOffById`, stops a running sequence
(STAFF), cancels queued lead messages and logs AUTO_STOPPED.

"Turn back on" clears it. A stopped enquiry sequence then resumes from its next step, at the step's
next 10:00 that isn't in the past. Missed steps aren't sent. Needs `leads.manage`.

## Where it shows

**Web, Marketing → WhatsApp page:**
- A new "Enquiries and trials" group above today's four (now titled "Members"). It has the seven
  cards with the same switch, wording editor, Meta status and preview.
- Each card shows its timing line, "N sent this month" and "N waiting".
- The page header adds "N leads replied" this month.
- The usage view's per-kind table includes the new kinds.

**Web, lead page:**
- A "Coming up by itself" panel lists the next automatic messages and call tasks with their times,
  from the same planning function the worker uses (below). It also shows the consent line ("Agreed
  to WhatsApp messages on the join page, 28 Dec") and the Stop or Turn back on button.
- History shows automatic sends ("WhatsApp sent automatically: First reply", with the outbox status:
  delivered or read), replies and stops.
- With no consent, the panel says why nothing is sent and offers the consent tick (Edit lead).

**Web, Add enquiry:**
- The consent tick.
- When it's ticked and First reply is on and connected, "First follow-up" gains a first choice, "Let
  WhatsApp follow up first", which is then the default. It saves no follow-up date; the call task
  comes on day 4 only if nothing else happens.
- Picking a call time instead keeps Part 1's behaviour. The sequence still runs, and the staff date
  wins over the call task.

**Phone, Follow-ups list (new APK; server fields are optional):**
- Each lead gains optional `autoWhatsApp: { at, kind, step: 1 | 2 | 3 | null }`, the latest automatic
  message sent. The app shows "WhatsApp sent automatically today, 10:00 AM (2 of 3)" for enquiry
  steps, or "WhatsApp sent automatically on 28 Dec (After the trial)" for trial ones.
- Each lead also gains optional `repliedAt` and `canReadReplies` (the gym is on coexistence). The
  app shows a green "Replied on WhatsApp, 9:42 AM" with "Read it in the gym's WhatsApp, then
  answer", or "Call them back". It shows while `repliedAt` is later than the latest staff outcome.
- `lastContact` now ignores automatic activities. *(My call: old APKs then show the staff's real last
  contact instead of calling an automatic message "WhatsApp opened". This replaces the canvas line
  about old apps.)*

**Phone, Dashboard card:** `followUps` gains optional `autoWhatsApp: { sentToday, repliedToday }`,
counted gym-wide for everyone who sees the card. The card gets one line: "GymPilot sent N WhatsApp
messages to enquiries today", with an "M replied" chip. It is hidden when both are zero.

## Data changes

- **`WaKind`** gains the seven kinds. **`WhatsAppTemplate`** gains `enabledAt` (set each time
  `enabled` goes from off to on) and the category to submit.
- **`WhatsAppMessage`:**
  - `memberId` becomes optional;
  - new optional `leadId` (relation to Lead, cascade on delete);
  - a check that exactly one of the two is set;
  - index `(gymId, leadId, createdAt)`.
  - Everything that reads `memberId` (sender, cancel, member history, usage) handles lead rows.
  - Lead phone numbers are decrypted with the lead's crypto, not `memberCrypto`.
- **`Lead`:**
  - consent fields above;
  - `waOptOutAt`;
  - `waRepliedAt`;
  - `autoOffAt` and `autoOffById`;
  - `autoStatus` (null, RUNNING, STOPPED or FINISHED), `autoStartedAt`, `autoEndedAt`,
    `autoEndReason`.
- **`WaConsentSource`** gains META_FORM. **`LeadActivityKind`** gains WHATSAPP_AUTO, WHATSAPP_REPLY
  and AUTO_STOPPED, all logged as `automatic`. They don't count as done in Part 1's progress, which
  counts staff CALL and NOTE only.
- The join-form and Meta SQL functions are replaced in a migration to take and record the consent
  time and source. RLS and device policies are extended for the new columns as the marketing
  migration does.

## Sending: one planner, the existing sender

- **Planner.** A new jobs-worker step, every minute, for connected gyms whose plan has Marketing.
  - It starts sequences, queues due steps, finishes sequences into the call task, stops sequences
    whose stop condition now holds, sets the "Came for the trial" task, and queues trial messages.
  - It reads lead state, so it also covers changes made where WhatsApp rows can't be written, such
    as a check-in from a biometric device.
  - Handlers that already hold the lead in a transaction (reply, STOP, staff stop, consent untick,
    the app's outcome sheet, Mark as lost, trial booking, the sale) stop the sequence there too.
  - Bounded per gym per run, like the sender.
- **One pure planning function**, `planLeadAutomation(lead facts, gym settings, now, timeZone)`,
  returns what's due now and what's coming. The planner and the lead page's "Coming up by itself"
  both use it, so the page never promises something the worker won't do.
- **The sender** is unchanged in shape: quiet hours, at-most-once, error handling and the status
  webhook all apply to lead rows.
  - `cannotMessage` gains the lead rules above and is re-checked at send time.
  - On a successful send to a lead, it logs WHATSAPP_AUTO in the same transaction as the SENT
    status.
  - *(Builder: map Meta's marketing-limit error, 131049, to FAILED with no retry. For the enquiry
    sequence that counts as a step not sent, not as "can't reach them". For trial messages nothing
    else happens: a missed trial still gets `leadAlerts`' call task, and After the trial still gets
    the day-2 task.)*

## Permissions and plans

- Same as today's WhatsApp: the page needs `leads.view` to see and `marketing.manage` to switch and
  edit. The consent tick and Stop or Turn back on need `leads.manage`.
- Only gyms whose plan includes Marketing. Read-only gyms see everything and change nothing. The
  planner skips them, as the sender skips gyms that aren't ACTIVE or TRIAL.

## Privacy

- No reply text is ever stored. A reply sender's number lives only in the pending webhook row until
  it is processed.
- Logs carry counts and ids, never names or numbers.
- The phone app keeps lead data in memory only, as in Part 1.

## Testing

Tests use the test database only; never run seeds.
- **The planning function (unit):** every start condition, step dates from the First reply's sent
  date across quiet hours, switched-off and expired steps, the call task and its note, "never replace
  a staff follow-up", every stop reason, the 12-hour Trial-is-tomorrow skip, the 19:00 After-the-trial
  cut-off, no catching up, one sequence per phone.
- **Integration:** a join-form lead, a Meta lead with a WhatsApp checkbox and an Add enquiry lead each
  start a sequence.
  - A reply stops it and sets "Replied on WhatsApp".
  - STOP opts out the lead and the member.
  - A trial booking stops the enquiry part and queues Trial booked.
  - A device check-in leads to After the trial and the day-2 call task.
  - Leads existing before deploy start nothing.
  - A lead outbox row sends through the fake Graph client.
- **Webhook:** non-STOP replies are stored without text; the payload is cleared after processing.
- **API and app:** the new optional fields; the list no longer shows a running sequence's lead as
  "New enquiry"; `lastContact` ignores automatic activities; the app renders the sent and replied
  lines and the Dashboard line, and an old-shaped response still renders.

## Rollout

1. Build, deploy, and test with the developer's own test WhatsApp number and test phones. The prod
   Meta app is still in App Review, so real gyms can't connect yet.
2. The new templates go to Meta switched off. Owners switch them on after approval.
3. New APK for the phone lines. Old APKs keep working without them.

## Left to the builder

- Page and panel layout within the canvas's look, and exact copy beyond what's quoted here.
- How the planner is split into files, and its batch sizes.
- The SQL function changes and RLS details.
- The exact Meta error codes.
- How Meta reports the consent checkbox.
- Test layout.
- Doc updates: `docs/MARKETING.md`, the WhatsApp owner guide (new messages, coexistence for reading
  replies, the Meta form question) and the Help page if it lists WhatsApp messages.

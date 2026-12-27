# Lead follow-ups on the phone (Part 1)

Design canvas (approved by the user, 2026-12-27): https://claude.ai/artifact/7KfprSw7CLVyWiVw6KsNhy

## Why

When an enquiry comes in, staff set a next follow-up. Today nothing shows them, in one place,
who to call today. Sales staff call from their phones, so the list has to live in the GymPilot
app, with one tap to call, one tap to WhatsApp, and a quick way to record what happened and when
to call next.

What the user said: "today followup yaaralem irukanga nu oru list", "sales manuall um call panni
pesuvanga", "mobile la thaan call pannuvanga", "Front desk-ku thani tab, owner-ku Dashboard card
podhum". Part 2 (automatic WhatsApp to leads) is separate and comes later.

## What exists today

- Leads have `nextFollowUpAt` and `nextFollowUpNote`. Staff set them on the web lead page (Set
  follow-up). A trial that ends sets one automatically. Booking a trial sets one for the trial
  day at 10:00.
- The web Leads page has a "Follow-ups due" box: overdue and the next 24 hours, at most 10, with
  no actions.
- A bell notification (LEAD_FOLLOW_UP_DUE) goes to the assignee (or owners and managers) when a
  follow-up falls due.
- The web lead page logs a call, a WhatsApp (opens the chat and logs it) or a note.
- New leads are assigned to whoever adds them, unless a manager picks someone. Join-form and Meta
  leads can be unassigned.
- Join-form and Meta leads arrive with no follow-up date (they are written by database functions,
  not `createLead`). Old leads, and leads whose trial visit cleared the date, have none either.
- The staff app (Expo) has no leads at all.

## Goals

1. Front desk: a Follow-ups tab in the app. Owners and managers: a card on the app's Dashboard
   that opens the same list (no extra tab for them).
2. The list shows who to call: Overdue, Today, Tomorrow, with counts, for "Mine" or "Everyone",
   and how many are done today.
3. Each lead: Call (opens the phone dialler), WhatsApp (opens the chat and logs it), Done.
4. After a call, coming back to the app opens "How did the call go?": pick what happened and the
   next follow-up in a few taps. Done opens the same sheet titled "What happened?".
5. The web Add lead form (also opened by the top bar's Add enquiry) sets the first follow-up.

## Non-goals (Part 1)

- Automatic WhatsApp messages to leads, and the "WhatsApp sent automatically" line (Part 2).
- A lead detail screen, adding or editing leads, or reassigning them in the app.
- A Follow-ups page on the web (the web keeps its "Follow-ups due" box).
- Call recording or call duration.

## Anti-goals

- Leads nobody calls because a filter hid them: "Mine" includes unassigned leads, and New leads
  with no follow-up date are listed.
- Phone numbers or names stored on the device: the app keeps this data in memory only.
- Trainers, or gyms without Marketing in their plan, seeing any of this.
- Buttons that look like they work on a read-only gym.
- A slower Add lead form for walk-ins: the follow-up is preset to Tomorrow.

## Who sees it

- Gym plan has Marketing, and the role has `leads.manage` (owner, manager, front desk). The server
  checks both on every request, as the web does.
- Front desk: a "Follow-ups" bottom tab, between Members and Classes.
- Owner, manager: the Dashboard card; the list opens from it as a screen without a tab.
- Read-only gym (expired subscription): the list shows; Call still dials (it changes nothing in
  GymPilot); WhatsApp logging and Save are refused by the server with its read-only message, and
  the app shows that message.

## The list (app)

- Which leads (user's answer, 2026-12-27): open leads with a follow-up date, due at that date; and
  New leads with no date, due from the moment they came in (so a join-form or Meta enquiry shows at
  once under Today, and older uncalled ones under Overdue). Their note reads "New enquiry". Open
  leads past New with no date (Contacted, Trial booked, Trial visited) are not listed.
- Day filter, as chips with counts: Overdue (due before today, gym time zone), Today (due today),
  Tomorrow (due tomorrow). Default: Today; if Today is empty and Overdue isn't, Overdue.
- Scope switch: Mine (assigned to me, or to nobody) and Everyone. Default: Mine for the front
  desk, Everyone for owners and managers. In Mine, an unassigned lead shows an "Unassigned" tag.
  *(My call: Mine includes unassigned leads for owners and managers too, one rule for everyone.)*
- Progress line: "X of Y done today". *(My call: a lead counts once.)* X = leads in scope with
  an outcome saved today; Y = X + open leads in scope due by the end of today (overdue included)
  that have no outcome saved today. A lead saved as "No answer, Later today" counts as done and
  still shows in the open list at its new time, without counting twice.
- Each card: name, stage chip, phone, source, due time (date too when not today), "Overdue" or
  "Due now" chip, the follow-up note, the last contact ("Called yesterday: no answer", "WhatsApp
  opened today, 10:02 AM", or "Not contacted yet"), and Call, WhatsApp, Done.
- Below the open ones on the Today view: "Done today" with each lead's outcome and its next step
  ("Next: tomorrow, 11:00 AM", "Trial: Saturday 29 Dec", "Moved to Lost"). *(My call: it lists
  leads with an outcome saved today that are not due again today; the outcome comes from the
  latest outcome saved today, and the next step from the lead as it is now, so a change made later
  on the web shows correctly.)*
- Pull to refresh. Only open leads (New, Contacted, Trial booked, Trial visited) are listed.

## How did the call go? (the sheet)

- Opens by itself when the app comes back to the foreground after Call was pressed (within two
  hours of the press). Done opens it any time. One sheet at a time.
- What happened (one choice): Talked, interested · No answer · Busy, call back · Booked a free
  trial · Not interested. *(My call: "Booked a free trial" is offered only for New and Contacted
  leads; a lead already in a trial can't book another, so the option would only fail.)*
- Next follow-up: Later today · Tomorrow · In 3 days · Next week · Pick a date, plus a time.
  - Time default: the lead's current follow-up time of day, else 11:00.
  - Later today = now + 2 hours, rounded up to the next half hour; hidden when that is after
    21:00 gym time.
  - Default choice by outcome: Talked → In 3 days; No answer → Tomorrow; Busy → Later today (else
    Tomorrow); Booked a free trial → Tomorrow, labelled "Trial day" (date only).
  - Not interested hides the follow-up and says the lead moves to Lost (they can be reopened on
    the web).
- Note (optional).
- Save is all or nothing. *(My call: one new service saves the outcome in a single transaction,
  using the same steps as Mark as lost, Book trial and Set follow-up, which are split out so both
  paths share them. A failure leaves the lead as it was.)*
  - Not interested: the lead is marked Lost, reason "Not interested any more", with the note.
  - Booked a free trial: the existing trial booking runs for that day (it sets its own follow-up
    on the trial day at 10:00). Its refusals show as they are (already a member, had a trial,
    several members share the phone: "Book this trial on the web, where you can pick who it's
    for"). *(My call: the app never sends a manager override; a manager who wants one uses the
    web.)*
  - Otherwise the next follow-up is set; its note is the staff note if given, else "Call again"
    (No answer), "Call back" (Busy) or "Ask about joining" (Talked).
  - Talked or Busy moves a New lead to Contacted (someone answered). No answer leaves the stage.
  - An activity is logged: kind CALL when the sheet came from Call, NOTE when it came from Done;
    body "<outcome>" or "<outcome>: <note>"; `data: { outcome }`. "Done today" and the last
    contact line read these. The follow-up, stage change, trial and Lost steps log their usual
    activities too, so the web timeline reads the same as when staff do each step there.
  - A toast confirms: "Saved. Next call with Arun: Sat, 11:00 AM." (or "Trial booked for …",
    "Moved to Lost.").

## WhatsApp button

Logs a WhatsApp activity through the server (as the web's WhatsApp button does) and opens the chat
from the server's link. It does not count as done.

## Dashboard card (app)

For anyone who can see follow-ups: "N to call" (open, due by the end of today), an "N overdue"
chip, "X of Y done", the next lead due with a Call button, and "Open follow-ups". The figures
cover Mine for the front desk and Everyone for owners and managers, matching the list's default.

## Notifications

In the app's inbox, a "follow-up due" or "new lead" notification opens Follow-ups for roles that
can see it.

## Web: first follow-up in Add lead

- New leads only (hidden when editing): a "Next follow-up" section with Today · Tomorrow · In 3
  days · Next week · Pick a date, a time (default 11:00) and "What to do" (optional; default
  "Follow up"). Default choice: Tomorrow.
- Saved with the lead as its next follow-up, with a "Follow-up set" activity. When the phone
  already has an open lead (the form adds a note to it), the follow-up is set on that lead too.

## API (mobile)

- `GET /staff/follow-ups?scope=mine|everyone&day=overdue|today|tomorrow`: counts for each day,
  progress, the leads for that day, and (for today) Done today.
- `POST /staff/leads/{leadId}/outcome`: what happened, the next follow-up (local date and time)
  or the trial day, the note, and whether it came from a call. *(My call: it returns facts, not
  sentences: the outcome, the next follow-up time or null, the trial start date or null, and
  whether the lead is now Lost. The app writes the toast. The list returns each lead's next step
  the same way.)*
- `POST /staff/leads/{leadId}/whatsapp`: logs it, returns the chat link.
- `GET /staff/dashboard` gains an optional `followUps` summary (null when not allowed).
- The current gym gains an optional `followUps` flag (plan has Marketing and the role has
  `leads.manage`), which the app's tabs use. Older apps ignore both.

## Approaches considered

- **A, chosen: two parts.** Part 1 is this document; Part 2 adds automatic WhatsApp, which waits on
  Meta's template approval anyway. Part 1 is useful alone and needs one app build.
- B: both parts at once. Rejected: nothing ships until Meta approves.
- Building the list as a phone-friendly web page instead of in the app was not chosen: staff
  already use the app, and the app can notice the return from a call and keep data in memory only.

## Constraints

- Gym time zone for every day boundary and time. Dates and times entered as local `YYYY-MM-DD` and
  `HH:mm`, as the web's Set follow-up does. *(My call: the follow-up choices and their defaults
  (Later today, Tomorrow, the 21:00 cut-off) are one shared function that takes "now" and the gym
  time zone, which the app already has; the server only checks that the time it gets is not in
  the past. The two-hour window after Call is plain elapsed time on the phone.)*
- Every write goes through the lead services' own checks and steps (permissions, plan, read-only,
  audit, RLS); nothing in the app writes around them.
- Needs a new APK for the app part; the web part ships with the next deploy.
- Never run seeds; integration tests use the test database only.

## Left to the builder

Component structure, query keys, how the app remembers a pending call, and the exact layout within
the canvas's look (the app's own components and Ionicons, not the canvas's drawn icons).

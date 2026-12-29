# Marketing module

Leads, the lead board, a public join page and tracking that runs by itself: a lead moves to
"Trial visited" when they check in, and to "Joined" when a membership is sold to them, with the
revenue credited to where the lead came from. Web pages live under `/g/{gym}/marketing`, the
public join page at `/join/{gym}`, server code under `src/server/services/marketing/`, shared rules
in `packages/shared/src/domain/marketing.ts`.

**Status:** part 1 (leads, free trials, automatic tracking, join page, alerts) built 2026-12-13.
Part 2 (Meta lead ads, stages sent to Meta, ad spend) built 2026-12-19: see [MARKETING_META.md](MARKETING_META.md).
Part 3 (automatic WhatsApp messages from the gym's own number) built 2026-12-21: design in
[superpowers/specs/2026-12-20-whatsapp-messages-design.md](superpowers/specs/2026-12-20-whatsapp-messages-design.md).
Lead follow-ups part 1 (the Follow-ups tab in the app, call outcomes) built 2026-12-28: design in
[superpowers/specs/2026-12-27-lead-follow-ups-design.md](superpowers/specs/2026-12-27-lead-follow-ups-design.md).
Lead follow-ups part 2 (automatic WhatsApp to enquiries and trials) built 2026-12-29: see
[Automatic WhatsApp to enquiries and trials](#automatic-whatsapp-to-enquiries-and-trials) below, design in
[superpowers/specs/2026-12-29-lead-follow-ups-part-2-design.md](superpowers/specs/2026-12-29-lead-follow-ups-part-2-design.md).
SMS is not planned.

Reviewed screens (sample data): https://claude.ai/artifact/NdSMuvmydB1spKszAY4yQ1 — the
overview, lead board, lead details, ad builder, automatic messages and join page.

## Why

Gym owners asked for marketing and lead generation with automatic tracking. Today enquiries live
in notebooks, WhatsApp chats and spreadsheets: walk-ins are forgotten, nobody follows up on time,
and nobody can say which ad or channel actually brought paying members. The module answers
"where do my members come from, and what did it cost?" without staff having to remember to
update anything.

## Parts

1. **Leads, board and auto-tracking** (this document's detail). Works for every gym on day one,
   with or without ads.
2. **Meta connect.** Facebook Login for Business; leads from Meta lead forms arrive by webhook;
   daily ad spend is pulled in; the overview shows spend → leads → trials → joined → revenue;
   "trial visited" and "joined" are sent back to Meta (Conversions API). Needs Meta Business
   Verification and App Review (`leads_retrieval`, `ads_read`, `pages_manage_ads`), so that
   paperwork should start now.
3. **Ad builder and automatic messages.** Create ads from templates in the app (the gym's own
   ad account pays Meta; `ads_management`), and the automatic messages (welcome, trial reminder,
   missed trial, "still thinking?", renewal, inactive, win-back, birthday) over email and SMS
   (existing providers) and WhatsApp (new: WhatsApp Business API, Meta-approved templates).

Parts 2 and 3 get their own detailed design when we reach them.

## Goals (part 1)

- Every enquiry gets recorded in seconds, from the front desk or from the gym's public join page.
- Every lead has an owner (a staff member) and a next follow-up, and staff are reminded.
- Stages move by themselves where the system can see what happened: trial visit (any check-in
  method, including eSSL fingerprint) and joining (a membership sale).
- Owners see leads, trials, joins and revenue by source.

## Non-goals (part 1)

- Anything that talks to Meta or Google (part 2–3).
- Automatic messages (part 3). Part 1 has a "WhatsApp" button that opens a chat with the lead
  (`wa.me` link, no API, no cost) and logs that it was used.
- Member-app referral codes. Part 1 records "referred by" (a member picked by staff); in-app codes
  and rewards come later.
- Leads in the staff mobile app. Web only for part 1.
- Ad spend, cost per lead, return on spend (they need part 2's spend data).

## Anti-goals

- Leads must not pollute the gym's member numbers. Someone on a free trial is not a member: they
  must not count toward the plan's member limit, active members, retention or revenue.
- No fake automation: a stage moves automatically only on a real event (check-in, sale); everything
  else is a staff action, and the history shows which is which.
- No spam: the public form can't be used to flood a gym, and nobody gets marketing messages without
  consent (stored now, used by part 3).

## Decisions

1. **A lead is its own record, linked to a member once they come in.**
   `Lead`: name, phone (encrypted, with the gym-scoped blind index used for members), optional
   email, source, source detail, goal, best time, interested plan, assigned staff member, stage,
   next follow-up (time + note), lost reason, marketing consent (+ when), `memberId` once linked,
   join details (when, invoice, amount). `LeadActivity` is the append-only history: each entry has
   a kind, `automatic` true/false, the staff member (if any), a short text and when.

2. **Sources** are a fixed list so reports group cleanly: Walk-in, Phone call, Website join form,
   Member referral (with the referring member), Instagram, Facebook, Google, Other. "Source
   detail" is free text (campaign name, "flyer at college", UTM campaign from the join link).
   Part 2 adds Meta ad/campaign ids alongside.

3. **Stages:** New → Contacted → Trial booked → Trial visited → Joined, plus Lost (with a reason
   from a short list + note). Staff can drag a card to any stage, except into Joined, which only a
   sale does (so revenue is always real). A lost lead can be reopened.

4. **Booking a trial creates a trial member.** Check-ins (name search, member number, QR,
   fingerprint) only work for a member with an active membership, so "Book trial" creates — or
   links, if the phone matches — a `Member` with:
   - `prospect = true`: hidden from the members list by default (a "Trial visitors" filter shows
     them), not counted toward the plan's member limit, active members, dashboard numbers,
     retention or "membership expiring" alerts.
   - a **trial membership**: a membership on the gym's built-in "Free trial" plan (new plan type
     `TRIAL`, price 0, created per gym on first use, length from the gym's trial-days setting,
     default 3). No invoice. It never appears in the sell-a-plan list, renewals or plan reports.
   Because it is an ordinary active membership, every check-in path and the eSSL device sync work
   unchanged: the trial visitor can be enrolled on the fingerprint device at the desk and is
   removed from it when the trial ends, like any expired member.
   Only one trial per phone number per gym (a second trial needs a manager override).

5. **Trial visit is recorded automatically.** After an ALLOWED check-in (staff check-in, QR scan,
   or biometric punch) for a member linked to an open lead in New/Contacted/Trial booked, the lead
   moves to Trial visited and the history gets "Trial visit (auto) — checked in by fingerprint at
   7:12 am". One shared hook called from `checkInMember` and `checkInFromPunch`, inside the same
   transaction.

6. **Joined is recorded automatically.** When `sellMembership` sells a non-trial plan to a member
   linked to an open lead, the lead becomes Joined with the invoice and its total, and the member
   stops being a prospect (and starts counting toward limits — if the gym is at its member limit,
   the sale is refused with the usual limit message, before anything is written).
   - If staff skipped the lead and created the member directly, creating or editing a member whose
     phone matches an open lead links them (history: "Matched to member #123 by phone"), so the
     sale is still credited.
   - Revenue credited = the joining invoice's total. Later renewals are not credited to the lead
     in part 1.
   - Voiding that invoice puts the lead back to its previous stage and clears the credit.

7. **Follow-ups and reminders.** Each open lead has at most one next follow-up. New notification
   types `LEAD_NEW` (to the assigned staff member, or to owners/managers when unassigned) and
   `LEAD_FOLLOW_UP_DUE` (to the assigned staff member when due, once), through the existing inbox
   and push job; a new preference "Leads" turns the push off. The jobs run also flags **missed
   trials**: a trial that ended with no visit sets a follow-up "Missed trial" due now.

8. **Public join page** `/join/{gym}` (and a QR poster to print, plus a link to paste into
   Instagram bio or the gym's site; `?src=instagram&c=newyear` fills source and detail).
   - Fields: name, mobile, goal, best time, consent checkbox (unticked by default), with the gym's
     name, logo and brand colour from settings. On submit: "Thanks, we'll message you soon."
   - The owner can switch it off; it is off until switched on.
   - Abuse: a hidden honeypot field, rate limits per IP and per phone (existing `RateLimitBucket`),
     phone validated as a mobile number. The same phone within 30 days adds a history entry to the
     open lead instead of a new lead.
   - The page has no signed-in user, so the write goes through a narrow `SECURITY DEFINER`
     database function granted to the app role, the same way the `/iclock` device endpoint writes
     punches. The gym is resolved from its slug; only active gyms with the form on and the plan
     feature are accepted.

9. **Who can do what.** New permissions:
   - `leads.view`, `leads.manage` (add, edit, assign, move stage, log calls, book trials):
     owners, managers and front desk.
   - `marketing.manage` (join-page settings, trial days, delete leads, reassign anyone's leads):
     owners and managers.
   - Trainers have none. Revenue figures on the overview need `dashboard.financials`, so front desk
     sees counts only.
   RLS follows the existing per-gym policies; lead tables get the standard tenant policies.

10. **Plan flag** `featureMarketing` on platform plans (off by default, like the other add-ons),
    checked on every page, action and the public form.

11. **Privacy.** Phone is encrypted like members'. Deleting a lead (marketing.manage) removes it
    and its history; the linked member, if any, is untouched. Audit log entries for create,
    stage changes by staff, assign, delete and settings changes. Consent and the time it was given
    are stored for part 3.

12. **Matching and uniqueness** (my calls after the builder review).
    - Leads use the same `phoneBlindIndex(gymId, phone)` and phone normalisation as members.
    - At most one *open* lead (not Joined or Lost) per phone and per member, enforced by partial
      unique indexes. Automatic moves only ever touch the open lead; Joined and Lost leads are
      never moved automatically.
    - Phone matches exactly one member → link. Matches several (a family on one number) → no
      automatic link; staff pick the member on the lead page.
    - "Book trial" for someone who already has an active or upcoming paid membership is refused
      ("already a member"). An ex-member gets "Sell membership" instead of a trial unless a
      manager overrides. One trial per phone is checked across leads and TRIAL memberships.
13. **Member limit at the sale.** Limit counts exclude prospects. When the member being sold to
    is a prospect, `sellMembership` runs the usual limit check (counting them) before anything
    is written, then clears `prospect` in the same transaction.
14. **Voiding the joining invoice.** Only the invoice stored on the lead counts. The lead returns
    to the stage it had before joining (stored at join time). The member becomes a prospect again
    only if they have no other non-trial membership. Joined is otherwise final (staff can't move a
    Joined lead), so nothing can happen to the lead in between.
15. **After a trial with no join.** The lead stays open with a "trial ended" follow-up until staff
    mark it Lost. The prospect member stays hidden and is removed from the fingerprint device like
    any expired member. Nothing is deleted automatically in part 1; deleting a lead offers to delete
    its prospect member too (only if that member never paid). "Missed trial" applies only to leads
    that had a trial booked.
16. **Public form plumbing.** A separate read-only function returns only the gym's public fields
    (name, logo, brand colour, address, opening hours, form on/off). The `LEAD_NEW` alerts for
    form leads are created by the jobs run (leads not yet notified), not inside the database
    function. The per-IP rate limit uses the same client-IP helper as the trial-request sign-up.
17. **Unassigned leads** alert owners and managers. No round-robin in part 1.
18. **Plan feature switched off.** Marketing pages and the join page go away, but data is kept
    and the automatic hooks keep updating existing leads, so nothing is wrong if it is switched
    back on. Trial members keep their trial until it ends.

## Screens (part 1)

From the reviewed canvas, minus what needs Meta:

- **Overview** — leads, trial visits, joined, membership revenue (period selectable: 7 / 30 / 90
  days); "Where leads come from" table (leads, trials, joined, conversion, revenue per source);
  follow-ups due today and overdue; "tracked automatically today" feed. No ad spend card until
  part 2.
- **Leads** — board with the six columns, search, source and staff filters, drag to move; a list
  view with the same filters for long boards; "Add lead" dialog.
- **Lead details** — details, stage bar, next follow-up, actions (Log call, Add note, WhatsApp,
  Book trial, Sell membership → existing sale page for the linked member, Mark lost), history with
  automatic entries in blue.
- **Lead forms** — join page on/off, trial days, link with source presets, printable QR poster.
- Reports gets a "Leads" CSV export (reports.export).

## Automatic WhatsApp to enquiries and trials

Built 2026-12-29 (lead follow-ups part 2). GymPilot sends these from the gym's own WhatsApp number,
through the same outbox and sender as the member messages. They are on the WhatsApp page under
"Enquiries and trials", each with its own switch and editable wording, and go to Meta for approval
switched off. Every lead message goes out between 8 AM and 9 PM gym time, and nothing is sent to
catch up on what was missed while a message was off.

**The seven messages**

| Message | When |
| --- | --- |
| First reply | Right away when a lead is added. After 9 PM it waits until 8 AM. |
| Reminder 1 | The day after First reply was sent, 10 AM, if nothing has happened. |
| Reminder 2 | Day 3 after First reply, 10 AM. The last message before the call task. |
| Trial booked | Right away when a trial is booked. |
| Trial is tomorrow | The evening before, 6 PM. Skipped if Trial booked was sent or queued less than 12 hours before, or the trial starts today. |
| After the trial | 2 hours after their first trial check-in. Dropped if that is after 9 PM. |
| Missed the trial | The day after the trial ends with no visit, 10 AM. |

First reply, Reminder 1 and Reminder 2 are the enquiry sequence. If nothing stops it, a call task
("No reply to N WhatsApp messages") appears on Follow-ups at 10 AM on day 4 (day 2 if only Reminder 1 is
on, day 1 if both reminders are off). While the sequence runs, a New lead with no call date isn't listed on
Follow-ups. A staff follow-up date is never replaced.

**Who gets them.** Only leads with a WhatsApp agreement recorded after this was deployed. The
agreement comes from the join page's WhatsApp tick (now worded to cover trial messages), the
"Agreed to get WhatsApp messages" tick on Add enquiry and Edit lead, or a Meta lead form (below).
Leads that existed before the deploy get nothing until staff tick the box. A STOP from that phone
number later than the agreement always wins.

**What stops the enquiry sequence.** They reply; a trial is booked; a call is saved in the app as
"Talked" or "Busy"; they join; they are moved to Lost; they send STOP or the tick is removed; staff
press "Stop automatic messages" on the lead page; WhatsApp can't reach the number (a call task is
set: "WhatsApp didn't reach them — call them"); the gym disconnects WhatsApp; or First reply is
switched off before it was sent. Calls logged on the web have no outcome, so they don't stop it.
Trial messages keep going after a reply, because they are about a trial already booked.

"Turn automatic messages back on" (lead page) resumes a staff-stopped sequence from its next step,
at the next 10 AM. Missed steps are not sent.

**Replies.** GymPilot never stores the text of a reply. It notes that the lead replied, stops the
enquiry sequence, and puts the lead on Follow-ups now with "Replied on WhatsApp". To read the reply,
staff open the gym's own WhatsApp Business app, which works only when the gym connected its number
together with the WhatsApp Business app (coexistence). Gyms connected without it see "Call them
back" instead.

**Came for the trial.** Two days after a trial visitor's first check-in, at 10 AM, if they haven't
joined, have no call date and the trial hasn't ended, Follow-ups gets "Came for the trial, not
joined yet". This is a follow-up rule, so it applies with or without WhatsApp.

**WhatsApp consent on a Meta lead form.** In Meta's form builder, either add a custom disclaimer
with a checkbox whose key contains "whatsapp" (for example `whatsapp_updates`), or add a question
whose field key contains "whatsapp" (Meta builds the key from the question text, for example "Can
we send you WhatsApp updates?") with Yes as an answer. A ticked checkbox or a Yes answer records
the agreement; a No answer stays in the lead's notes. The "offers and news" consent keeps its own
rule.

**Where it shows.**
- Web lead page: a "Coming up by itself" panel with the agreement, what is planned and what blocks
  it, plus Stop / Turn back on. The history shows each automatic message with its delivery status.
- Web WhatsApp page: sent-this-month and waiting counts per message, and "N leads replied" for
  the month.
- Phone app (new APK): "WhatsApp sent automatically …" on each Follow-ups card, a green "Replied on
  WhatsApp" block, and a Dashboard line "GymPilot sent N WhatsApp messages to enquiries today". Older
  APKs keep working and simply don't show these lines.

## Guest passes and referrals

Built 2026-12-29 (spec: `docs/superpowers/specs/2026-12-29-guest-pass-freeze-design.md`). Members bring
friends from the phone app; each friend arrives as a lead the front desk can follow up.

**Settings** (Lead forms page, "Guest passes and referrals", owners and managers): guest passes on or
off, passes per member each month (1 to 10, default 1), and the days added to a member's plan when a
friend they brought joins (0 to 90, 0 means no reward).

**Guest pass** (More → Bring a friend → Send a guest pass): the member enters the friend's name,
WhatsApp number and a visit day (today up to 14 days ahead) and ticks that the friend agreed to the
gym's WhatsApp messages. The server:
- refuses with one neutral answer ("This number can't get a guest pass. Ask the front desk.") when
  the number is already a member or an open lead, and refuses when the month's passes are used, the
  member has no active plan, or passes are off;
- creates a **Referral** lead, unassigned, marked "Guest pass from <member>", with a follow-up at
  10:00 on the visit day ("Guest of <member>: free visit on <day>");
- records the WhatsApp agreement (source "guest pass"), but the enquiry messages (First reply and its
  reminders) never start for a guest: the member already sent the invite. Trial messages still go if
  staff book a trial;
- returns the invite text; WhatsApp opens on the member's phone to send it. Nothing is sent from the
  gym's number.

Staff see the friend on Follow-ups with a "Guest today" (or "Guest") chip and "Guest of <member> ·
M-000123". The lead page says the agreement came "when a member sent them a guest pass".

**Referral link and code**: each member has a code (first-name letters, up to 6, plus their member
number, e.g. PRIYA42). The share link is the join page with `?src=referral&ref=CODE`; a join-form
enquiry with a matching code becomes a Referral lead linked to that member. Without an open join page
there is no link to share.

**Reward**: when a referred lead's first membership is sold, the member who brought them gets the
gym's reward days added to their current plan, once, with a notification ("Rahul joined. 15 days were
added to your plan."). With no current plan nothing is added and the lead's history says so. Voiding
the sale doesn't take the days back.

**Phone app** (new APK): Bring a friend (passes left, reward, code, share link, people invited and
how far each got), Send a guest pass, a Bring a friend row on Home, the Follow-ups guest box. Older
APKs simply don't show these.

## Constraints

- Next.js in this repo differs from the usual; read `node_modules/next/dist/docs/` before writing
  pages (AGENTS.md).
- Local Postgres 18, schema `gym-admin-portal`, app role `gym_app`; migrations via
  `npm run db:migrate`; grants in `prisma/sql/002_grants.sql`. Never reseed the dev DB.
- Shared types and validation in `packages/shared` (used by mobile too).

## Approaches considered

- **Lead as its own record, trial visitor as a prospect member (chosen).** Check-in, fingerprint
  devices and sales work unchanged; the `prospect` flag keeps member numbers honest.
- *Leads only, with a separate trial-pass check-in path.* Avoids prospect members but duplicates
  check-in rules in three places (desk, QR, eSSL) and the device sync; rejected.
- *Leads as members with a status.* Simplest schema, but every member query and report would
  need to exclude enquiries that never came in; rejected.
- Build order: part 1 first (works without Meta, while Meta's review runs), then Meta connect,
  then the ad builder; "ads first" and "all at once" were rejected (see conversation, 2026-11-23).

## Left to the builder

- Exact table and column names, indexes, and how the board's drag-and-drop is implemented.
- The lost-reason list and the goal list (sensible short lists).
- Where the `prospect` exclusion lives (a shared `where` helper is expected) and finding every
  member count, report and alert that needs it.
- Tests in the style of the existing suites: unit for the shared rules, integration for
  services (auto-tracking hooks, RLS, public form limits), one browser flow (add lead → book
  trial → check in → sell → Joined).

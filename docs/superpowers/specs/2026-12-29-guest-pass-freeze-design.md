# Guest pass, referrals and freeze requests: design

Approved boards: https://claude.ai/artifact/NjLf3jBTfwE8Z8GUKPgqGK (user: "ok approved, start building", 2026-12-29).

## Why

- **Guest pass and referral** bring new people in through members, and every one lands in Follow-ups as a lead,
  so the gym's existing follow-up work picks them up.
- **Freeze request** keeps members who travel or fall sick, instead of them quietly not renewing. It also saves
  the desk phone calls.

## Goals

- Member app:
  - "Bring a friend": passes left this month, days earned, the member's referral code to share, and the people they invited.
  - "Send a guest pass": friend's name, WhatsApp number and visit day, plus a "they agreed to WhatsApp messages" tick.
    It then opens WhatsApp on the member's phone with the invite filled in.
  - "Freeze my plan": start, length, reason, optional note, and the new end date shown before sending.
  - Home plan card: "Freeze requested" with Cancel request while waiting; the existing Frozen state once approved.
- Staff:
  - **Phone:** owners and managers get a "Freeze requests" group on Alerts with Approve and Decline (Decline asks for a reason).
  - **Web:** the member page shows a pending request with the same two buttons.
  - **Front desk:** sees the guest on Follow-ups, with "Guest today" and whose guest it is.
- **Gym settings (web, Lead forms page):** guest passes on or off, passes per member per month (default 1), and
  reward days when a referred friend joins (default 15).
- **Reward:** when a lead a member referred joins (first paid membership), the referrer's current plan gets the reward
  days and they get a phone notification.

## Non-goals

- Coins or points, and WhatsApp messages from the gym's number about freezes or guest passes.
  The member's own WhatsApp carries the invite. Phone notifications carry freeze decisions.
- A trial membership booked automatically for the guest. Staff book one at the desk if the guest should check in.
- Members ending a freeze early by themselves. The desk does it as today.

## Decisions (mine unless noted)

1. **Who decides freezes.** Approval needs `members.edit`, which only owners and managers have. Front desk sees the
   request on the member page.
2. **Freeze rules.**
   - The plan must allow freezing.
   - The start date is today up to 30 days ahead, and inside the membership.
   - 1–90 days, with no overlap with another freeze, and one pending request per membership.
   - Asking for more than the plan's freeze days left is allowed: staff see an amber warning and may still approve.
   - On approval:
     - a start date that has already passed becomes today;
     - the end date moves out by the number of days;
     - status becomes FROZEN when the freeze starts today (as today's staff freeze does);
     - the member gets a phone notification.
3. **Guest pass checks.** The function refuses when:
   - the gym has it off, has no marketing feature, or is suspended;
   - the sender's membership is not active today (checked in the app);
   - the month's passes are used (counted from the start of the gym-local month);
   - the number is the member's own, any non-deleted member's, or an open lead's.

   Members get one neutral message for the last three, so the app never reveals who is a member.
4. **The guest becomes a lead.**
   - Source Referral, referred by the member, detail "Guest pass from <name>".
   - Their WhatsApp agreement is recorded with the new source GUEST_PASS.
   - Unassigned, so the new-lead alert goes out as for join-page leads.
   - A follow-up at 10:00 on the visit day: "Guest of <name>: free visit".
   - The enquiry sequence (First reply and reminders) does not start: the lead is created with automatic messages
     stopped for the reason GUEST_PASS, which staff can turn back on.
5. **Referral code** is the member's first name (letters only, up to 6, upper case) plus their member number,
   e.g. PRIYA42.
   - No new column: it is unique per gym because member numbers are.
   - The share link is the gym's join page with `?src=referral&ref=<code>`. The join form stores the referrer when
     the code matches a current member.
   - The code card shows only when the join page is open.
6. **Reward.**
   - Given once per lead, on the first paid membership (`onMembershipSold`), when the lead has a referrer and the gym's
     reward days are above 0.
   - It goes on the referrer's current membership (active or frozen); with none, it is skipped and noted on the lead.
   - It is not taken back if that invoice is later voided (staff control voids; cost: a rare free reward).
   - Staff-added referrals count too.
7. **Members can't write leads, members or memberships** (database rules).
   - The guest pass, the member's invite list and the join-page referrer go through narrow SECURITY DEFINER functions.
     They read the member and gym from the session, never from parameters.
   - Freeze requests use member-action policies, as shop orders do.

## Data

- **Gym:** `guestPassEnabled` (false), `guestPassesPerMonth` (1), `referralRewardDays` (15).
- **GuestPass:** `id, gymId, memberId, leadId (unique), visitDate, createdAt`.
- **FreezeRequest:** `id, gymId, memberId, membershipId, startDate, days, reason (TRAVEL | MEDICAL | WORK | OTHER), note,
  status (PENDING | APPROVED | DECLINED | CANCELLED), decidedById, decidedAt, declineNote, freezeId, timestamps`.
  At most one PENDING per membership.
- **Lead:** `referralRewardAt`, `referralRewardDays`.
- **Enums:**
  - WaConsentSource gets GUEST_PASS.
  - NotificationType gets FREEZE_REQUEST (staff), FREEZE_APPROVED, FREEZE_DECLINED and REFERRAL_REWARD (member).

## Old apps

Every new response field is optional. Older APKs simply don't show the new rows.

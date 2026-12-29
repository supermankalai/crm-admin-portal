# Members

Notes on member features that need more than the code says. Marketing (leads, guest passes and
referrals) is in `docs/MARKETING.md`.

## Freeze requests

Built 2026-12-29 (spec: `docs/superpowers/specs/2026-12-29-guest-pass-freeze-design.md`). Members ask
for a freeze in the phone app; an owner or manager decides. Staff can still freeze a plan by hand from
the member page as before.

**The member asks** (More → Freeze my plan, or Membership details → Freeze my plan): a start day (today
up to 30 days ahead), a length (7, 15, 30 days or another number, 1 to 90), a reason (Travel, Medical,
Work, Other) and an optional note. Before sending they see the plan's freeze days left and the new end
date. Rules:
- only a plan whose type allows freezing; not a plan that is being cancelled;
- one waiting request per plan; it can't overlap a freeze already planned;
- asking for more than the plan's freeze days left is allowed: staff see a warning and decide.

While it waits, Home's plan card shows "Freeze requested" with Cancel request. The member can't end an
approved freeze early from the app; the front desk can.

**Staff decide**: owners and managers (`members.edit`) get a "Freeze request" notification. The request
shows on the member page (web) and in a "Freeze requests" group on Alerts (phone), with the new end
date and whether it fits the plan. Front desk see it on the member page but can't answer.
- **Approve** makes the same freeze staff make by hand, from the asked day, or today if that day has
  passed; the plan's end date moves by the frozen days, and the plan shows Frozen once the freeze
  starts. The member is told the dates.
- **Decline** needs a reason; the member sees it in the notification and the plan stays active.
- A request the member cancelled, or one already answered, can't be answered again. If something
  changed since it was sent (another freeze now overlaps, the plan ended), the request says why it
  can't be approved.

**Older APKs** ignore the new fields; the requests still reach owners as notifications.

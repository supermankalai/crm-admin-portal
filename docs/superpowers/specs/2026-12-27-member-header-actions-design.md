# Member header: Add biometric and Sell PT

Approved by the gym owner on 2026-12-27 from the design canvas "Member header: Sell PT and Add biometric"
(https://claude.ai/artifact/SqSzNHinpyAiXQK3mH8qjx).

## Why

The front desk adds a new member, takes the fee, then walks them to the fingerprint device and often
sells a PT package. Today the fingerprint is lower down on the Overview tab and PT selling is at the
bottom of the page. Two buttons beside Renew put both next to what they already press, and say at a
glance whether each is done.

## What it does

Header buttons, left of Renew, in this order: biometric, PT, then Collect/Renew, Edit, ⋯ as today.

**Biometric button** (only when the member page already shows the Fingerprint block: plan has devices,
an active device exists, the member isn't a trial visitor; and only when the device ID isn't someone
else's):

| Situation | Button | Click |
|---|---|---|
| Enroll waiting on a device | "Adding…" with seconds left | Opens the enroll dialog at its progress |
| Kept out on any device (blocked or removed, or being so) | Red "Biometric blocked" | Menu: why (one line), Change door access, Show fingerprint card |
| A finger on at least one device | Green "Biometric added" with a tick | Menu: where and how many fingers, door access, Add another finger (or Add on another device), Change door access, Show fingerprint card |
| Otherwise | Outline "Add biometric" | One online device: starts enrolling and opens the dialog. Otherwise the dialog asks which device |

States are checked in that order. Staff without check-in permission see only the done/blocked
states, never "Add biometric"; their menus hold only what they may do.

**Enroll dialog**: pick a device (only with 2+ devices; offline ones shown, disabled), then a 60-second
ring while the device waits, then "Biometric added" or "Not finished" with Try again. It uses the same
enroll action and status as the Fingerprint card. One watcher on the page polls each waiting enroll
and both the card and the header read it, so they always agree and the toast shows once.

**PT button** (for staff who see PT packages today):

| Situation | Button | Click |
|---|---|---|
| An active or upcoming package | Green "PT active" with a tick | Menu: each running package (name, sessions left, end date, trainer), Sell another package, Show PT packages |
| Otherwise, staff can sell and packages are on sale | Outline "Sell PT" | Opens the existing Sell PT package dialog |
| Otherwise | none | |

**Every tab**: the header shows on every member tab, so the data both buttons need loads on every tab.
"Show fingerprint card" and "Show PT packages" go to the Overview tab's block.

**Phone**: the two new buttons share a row of their own; Renew takes the full width of the next row.

## Non-goals

No server, schema or permission changes. No change to the mobile app. The Fingerprint card and PT
block stay as they are.

## Calls made while building (not shown on the canvas)

- "PT active" shows no session count on the button (it would push the buttons under the name on the
  member panel); the count is in its menu.
- Upcoming packages count as running.
- "Sell PT" is hidden in the header when no package is on sale (the PT block still shows its disabled
  button with the hint).
- Removed (delete mode) counts as blocked for the header.

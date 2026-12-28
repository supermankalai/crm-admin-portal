# Colourful mobile app: implementation plan

**Goal:** give every screen of the phone app the colourful look approved on 2026-12-28.

**Design source:** the design canvas "GymPilot app: colourful screens" (claude.ai artifact SL1Nb7pAkvmCjhhqveJRTV). Its "Colour rules" page and the owner/manager/front desk screens are approved. The user then said to build every screen directly ("start direct build, full mobile app"), so member, trainer and shared screens follow the colour rules without their own mockups.

**Approach:** restyle the shared building blocks first, so every screen picks up most of the look at once. Then restyle each screen by role, following the mockups and the colour rules.

## Global constraints

- Light theme only (`forceLightTheme`).
- No behaviour changes except one: the Dashboard follow-ups card becomes compact. It shows counts only, and the whole card opens `/followups`. It drops the next lead's name and the Call button.
- **Gym colour** (`useBrand` brand/onBrand): header band, main buttons, selected chips, switches, active tab.
- **Status tones** (background / text):

  | Tone | Background | Text | Used for |
  |---|---|---|---|
  | green | #DCFCE7 | #166534 | good, paid, allowed |
  | sky | #E0F2FE | #075985 | paused, starts soon, trial |
  | amber | #FEF3C7 | #92400E | needs a look soon |
  | red | #FEE2E2 | #991B1B | overdue, expired, denied |
  | zinc | #F4F4F5 | #3F3F46 | done with, no plan |
  | violet | #EDE9FE | #5B21B6 | leads |

- **Topic colours** (solid / tint):

  | Topic | Solid | Tint |
  |---|---|---|
  | money | #059669 | #D1FAE5 |
  | members, plans | #4F46E5 | #E0E7FF |
  | check-ins, contact | #0284C7 | #E0F2FE |
  | follow-ups | #7C3AED | #EDE9FE |
  | expiring | #D97706 | #FEF3C7 |
  | dues | #E11D48 | #FFE4E6 |
  | shop | #DB2777 | #FCE7F3 |
  | visits, workouts | #0D9488 | #CCFBF1 |

  Classes keep the colour the gym gave each class.
- **Text:** words stay dark on tints, white only on solid colour, and a status always has words.
- **Surfaces:** page background zinc-100. Cards are white with no border, rounded-2xl. Inputs are zinc-100 filled.
- **Copy and tests:** keep all existing copy and accessibility labels unless a task says otherwise, because tests query them. With RNTL 14, always `await fireEvent.*` and `await act(async …)`.
- **Never commit** `package.json` or the untracked personal files at the repo root.
- **Checks after every phase:** `cd mobile && npx jest`, `npx tsc --noEmit`, and eslint on the changed files.

## Phases

1. **Foundations.**
   - `lib/palette.ts`: topics, tones, avatar colours, initials.
   - `StatusChip`: add the violet tone.
   - `BandHeader` and `Screen`: the band scrolls with the content and has hero and right slots. The status bar area is filled with the gym colour.
   - Stack header options hook for every Stack layout, plus `BandTail` under native headers.
   - New pieces: `SectionHeading`, `IconSquare`, `InitialsAvatar`, `StatTile`.
   - Restyle `Card`, `TextField`, `ChipGroup`, `Button`, `EmptyState` and `ListRow`.
   - The status bar style follows the gym colour.
2. **Owner, manager, front desk.**
   - Dashboard, with the compact follow-ups card.
   - Members list and member profile.
   - Alerts.
   - Follow-ups list and the outcome sheet.
   - Add member, record payment, sell membership.
   - Shop orders, products, product edit.
3. **Member.**
   - Home, with the renew and profile photo sheets.
   - Workouts.
   - Progress, log measurements, progress photo.
   - Membership: card index and my membership.
   - Attendance, payments, invoice.
   - My details and delete account.
   - Studio and studio group.
   - Shop, cart, orders, order.
4. **Trainer.**
   - Schedule.
   - Clients, client, PT session.
   - Plans, plan, plan editor, assign.
5. **Shared.**
   - Login, OTP, invite, select gym.
   - Classes list and detail.
   - More, announcements, notifications, alert settings.
   - App lock, devices, password.
   - Live call and lock screen.
6. **Final.**
   - Full jest, tsc and eslint.
   - A fresh-reviewer pass.
   - Screenshots from a phone.
   - Then ask before merging, deploying or building an APK.

Progress ledger: `.superpowers/sdd/2026-12-28-colourful-app/progress.md`.

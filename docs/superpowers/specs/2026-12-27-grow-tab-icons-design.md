# Hub tabs: separate strips with icon tabs

Approved by the user on the Grow canvas, board "E. Chosen: separate strips, icon tabs"
(https://claude.ai/artifact/1htfCQx5YH58g2zv6rWpiM), 2026-12-27.

## Why

On the Grow hub the group names ("Find members", "Talk to members", "Sell more") sat in the same
bar as the tabs, in nearly the same type, so names and tabs looked alike: "everything feels like
text and buttons".

## What changes

The page tabs above each hub (`HubTabs` in `src/components/layout/gym-shell.tsx`):

- Each run of tabs with the same group gets its own strip (card background, border, rounded),
  with a 12 px gap between strips. The gap shows the groups; the group names are no longer shown.
- Screen readers still hear the group: each named strip is `role="group"` with
  `aria-label="<group name>"`. The whole row stays one `<nav aria-label="<Hub> pages">`.
- Every tab gets a 16 px lucide icon before its label (stroke 1.75). Each page in a hub has its
  own icon. Grow: Leads user-plus, Lead forms file-text, Meta ads megaphone, WhatsApp
  message-circle, Announcements bell, Home banners image, Shop shopping-bag, Studio clapperboard.
  Money: Payments credit-card, Membership plans tag, Reports chart-column.
- Hubs without groups (Money, Classes, Setup) show one strip, with icons.
- The ink pill still slides to the open tab, also across strips.
- The row scrolls sideways when it doesn't fit (phones). The open tab is scrolled into view, so
  on a phone with Studio open the row starts scrolled to Studio.

## Not changing

The dock, the page order, groups in `nav-config.ts`, permissions, command search.

## How

- `nav-config.ts`: new icon keys `leads`, `forms`, `ads`, `whatsapp` replace the shared
  `marketing` key, so every tab in a hub has its own icon. The layout passes `icon` to the shell.
- `@/domain/hubs`: `buildHubs` passes `icon` through like `group`. New pure helpers:
  `tabStrips(items)` splits a hub's tabs into runs of the same group, in nav order;
  `tabScrollLeft(...)` gives the scroll position that shows the open tab.
- The shell maps icon keys to lucide components with a `Record<NavIcon, LucideIcon>`, so a new
  key without an icon fails type-checking.

Tests: `tests/unit/web-hubs.test.ts` (icons passed through, strips, scroll position, unique icons
per hub in `GYM_NAV`). Layout is checked with screenshots, light and dark, desktop and 390 px.

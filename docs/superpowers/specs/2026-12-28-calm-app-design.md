# Phone app: Clean and calm, dark by default

Date: 2026-12-28. Branch: `feat/calm-app`, cut from `feat/colourful-app` at 97927f4.

## Why

The owner tested the colourful build (`feat/colourful-app`) on a phone and said it looks colourful but not premium or modern. What made it look that way:
- the gym colour floods a large band at the top of every screen;
- too many pastel topic colours;
- template-style tiles;
- the phone's default font;
- nothing moves.

From the mockups they picked **Direction A, "Clean and calm"**. They also asked that the app **open in a dark theme by default, with Light as a choice inside the app**. This reverses the owner's 2026-12-24 decision that the app is light only.

**The reference is the mockup:** https://claude.ai/artifact/26cLgTiN6pvJ8PnHvG789Y, page "Three directions".
- The approved screens are the boards titled "A. Clean and calm (my pick)": Owner Dashboard and Member Home.
- Those boards are drawn in Light. The Dark values below come from the same canvas's "Clean and calm, dark" page, which uses the same layout language on dark.

## Goals

- Every screen in the phone app follows Direction A: calm neutral surfaces, soft cards, one font, the gym colour used sparingly, and a few deliberate animations.
- The app opens in Dark the first time for everyone, existing users included. Under More, a member or staff user can switch to Light. The choice is saved on the phone and applied at launch with no flash of the other theme.
- Both themes stay readable with any gym colour (yellow, dark green, orange, indigo and the GymPilot orange fallback).

## Non-goals

- No change to features, data, navigation, permissions, copy or the server. This is a visual rebuild of the existing screens.
- The web app is not part of this work.
- No "same as phone" option for now: just Dark and Light.
- No haptics and no new imagery or illustration work. Product photos stay as they are today.

## Anti-goals (a failure even if it "works")

- The gym colour covering large areas again (bands, full-width headers, tinted page backgrounds).
- A rainbow of topic colours. Colour must mean something.
- A white flash on launch in Dark, or any screen still showing light grey or white cards in Dark.
- Text or icons that are hard to read in either theme, with any gym colour.
- Animation that slows people down: anything on a tap longer than about 250 ms, anything that replays every time a tab is revisited, or anything that ignores the phone's reduce-motion setting.

## Approaches considered

1. **Semantic colour tokens backed by CSS variables (chosen).** Add a small named set of colours to the Tailwind config, such as `bg-page`, `bg-card`, `text-ink`, `text-muted` and `border-line`. Their values are CSS variables, defined once for light and once for dark in `global.css`, and NativeWind switches them when `colorScheme.set()` runs. Each screen's class names change once, from `bg-white` to `bg-card` for example, and need no `dark:` variants. A `useTheme()` hook gives the same values as hex strings wherever a raw colour is needed (icon colours, React Navigation, the status bar, inline styles).
2. **`dark:` variants on every class.** Add `dark:bg-…` next to about 460 grey and white classes in 65 screens. This doubles the class strings, is easy to get half-right, and spreads the theme across every file. Rejected.
3. **A JS theme object with inline styles everywhere.** Drop NativeWind colours and pass `style={{ backgroundColor: t.card }}`. This is a much bigger rewrite and fights the codebase's existing NativeWind usage. Rejected.

## Design

### Colour tokens

These values are fixed; the builder copies them exactly.

| Token | Dark (default) | Light | Used for |
|---|---|---|---|
| page | `#0B0B0C` | `#F5F5F2` | screen background behind cards |
| card | `#161618` | `#FFFFFF` | cards, sheets, list groups, tab bar on Light |
| subtle | `#222225` | `#F0F0EC` | icon squares, inputs, segmented-control track, photo placeholders, chip background |
| line | `rgba(255,255,255,0.08)` | `#E8E8E3` | hairlines, card borders, dividers |
| ink | `#F4F4F5` | `#17171A` | main text, numbers, primary icons |
| muted | `#A1A1AA` | `#6B6B70` | secondary text, unselected icons and tab labels |
| tabbar | `#111113` | `#FFFFFF` | bottom tab bar |
| good | `#4ADE80` | `#15803D` | positive change ("+5 this month"), paid |
| warn | `#FBBF24` | `#B45309` | expiring, attention |
| bad | `#F87171` | `#B91C1C` | dues, errors, destructive actions |
| badge | `#E11D48` | `#E11D48` | unread counts (white text) |

Status chips use a soft background made from the status colour at low opacity (about 16% on Dark, 12% on Light), with the status colour as text. They always carry words, never colour alone.

### The gym colour

- **Where it appears:** the active tab pill, primary buttons, selected chips and switches, progress bars, the small dot before a hero label, the gym monogram, links, and the member's plan card. The plan card is the one bold, full-colour moment, as in the A mockup.
- **Where it never appears:** headers, page backgrounds, tinted cards, or as the main colour of words.
- **Keeping it visible:** from the gym's `brandColor`, derive:
  - `fill`, for buttons, the tab pill and bars: on Dark, lightened until it reaches at least 3:1 against `card`; on Light, the brand colour as is;
  - `mark`, for progress bars and other data graphics: at least 3:1 against `card` in both themes;
  - `accent`, for coloured words and links: at least 4.5:1 against `card`;
  - `onFill`, for text on `fill`: white or near-black, whichever reads better (the existing `onColor`).
  - The rule, as used in the approved canvas boards, goes in `lib/colors.ts` with these exact constants. Convert the brand colour to HSL `(h, s, l)`. Then step the lightness by 0.03 per step (up on Dark, down on Light), using saturation `max(s, 0.5)`, until the contrast target is met or the lightness leaves the range 0.04–0.96:
    ```js
    toward(bg, min) { let c = brand; for (let L = l; contrast(c, bg) < min && L > 0.04 && L < 0.96; L += dark ? 0.03 : -0.03) c = fromHsl(h, Math.max(s, 0.5), L); return c; }
    accent = toward(card, 4.5); mark = toward(card, 3); fill = dark ? toward(card, 3) : brand;
    ```
    `contrast` is the WCAG ratio that `contrastRatio` in `lib/colors.ts` already implements.
- **The member plan card** is a diagonal gradient from the gym colour to a darker shade of it, with a soft highlight in the top-right corner. Its text is `onFill` for the base colour, and the Renew button is a pill in `onFill` with gym-coloured text, as in MemberA.

### Font

- **Plus Jakarta Sans everywhere**, in weights 400, 500, 600, 700 and 800 (the font in the A mockups).
- **Type scale:**

  | Style | Size / line height | Weight | Extra |
  |---|---|---|---|
  | Screen greeting (h1) | 28/34 | 800 | letter-spacing −0.02em |
  | Section heading | 18 | 800 | |
  | Hero number | 48/52 (member plan days 56/60) | 800 | |
  | Stat number | 32/38 | 800 | |
  | Body | 15–16 | normal | |
  | Secondary | 13–14 | normal | |
  | Tab label | 12 | 600 (800 when active) | |

- Numbers use tabular figures.
- **For the builder:** existing `font-semibold` and `font-bold` classes must keep working with the custom font on Android, where a custom family does not pick weights from `fontWeight` by default. Pick the mechanism and prove it on an Android build.

### Layout language (from board A)

- **Header.** The gym band is gone. On tab screens the top is plain, on the page background:
  - left: the gym monogram (members: their photo or initial) with the gym name and role underneath; tapping it switches gym as today;
  - right: round 44 px icon buttons (bell; for members also the cart) on `card` with a `line` border, and a small red badge for counts;
  - then the date in `muted` and a large greeting or screen title.

  The status bar sits on the page colour: light icons on Dark, dark icons on Light. `BandHeader` and `Screen` change underneath, so screens keep calling them.
- **Cards.** `card` background, radius 20–24, padding 16–20.
  - Light: a very soft two-layer shadow, as in board A.
  - Dark: no shadow, a 1 px `line` border.
- **Stat grid.** Four numbers share one rounded block, split by 1 px lines (board A's 2×2 grid), instead of separate coloured tiles. Each cell has an icon and label in `muted`, a big number in `ink`, and a short line under it (status colour only when it means something).
- **Icons** sit in neutral `subtle` squares (radius 14), not coloured squares. The topic pastel colours (`TOPICS`, `AVATAR_COLORS`) are dropped. Avatars without a photo use `subtle` with `ink` initials.
- **Lists** are grouped in one card with hairline dividers and a chevron in `muted`.
- **Tab bar.** `tabbar` background with a top hairline. The active tab shows a 56×30 pill in `fill` behind the icon, with the icon in `onFill` and the label in `ink`, bold. Inactive tabs are `muted`.
- **Buttons.**
  - Primary: `fill` with `onFill` text, pill-shaped.
  - Secondary: `card` with a `line` border and `ink` text.
  - Destructive: `bad`.
- **Login, invite and choose-gym screens** follow the same look: page background, and the GymPilot or gym monogram in place of the coloured band and rings.
- **Live video screens** stay dark as they are.

### Motion

Use Reanimated, which is already installed. Every animation is skipped when the phone's reduce-motion setting is on.
1. **Count-up:** the Dashboard "Collected today" number and the member's "days left" count up over about 600 ms the first time the screen shows data in a session. They don't replay on revisits or refresh.
2. **First-load entrance:** on Dashboard and member Home only, cards rise 8 px and fade in, 40 ms apart, once per app session.
3. **Press feedback:** cards, list rows and buttons scale to about 0.97 while pressed (spring, under 150 ms).
4. **Tab pill:** the active pill grows in when a tab is selected (about 200 ms).
5. **Theme change:** applies instantly; no animated transition is needed.

### Theme setting

- **Where:** under More, a row "Appearance" opens a choice of **Dark** and **Light** (radio-style, the current one ticked).
- **Storage:** the choice is saved on the phone (AsyncStorage). It is not tied to the account, and it applies to every gym and role on that phone.
- **Default:** with nothing saved, Dark, including for people updating from the light-only version.
- **At launch:** read the saved choice and apply it before the first screen is shown, while the splash screen is still up, so neither theme flashes.
- **Splash:** the splash screen and the Android window background become `#0B0B0C` (today's splash is navy `#0b1220`). Someone who chose Light sees that dark splash for a moment before the light screen. That is accepted; a theme-aware native splash is not worth the work. *(My call.)*
- **System dialogs:** alerts, date and time pickers and the keyboard follow the theme the app sets through `colorScheme.set()`, which sets React Native's `Appearance`, as far as Android allows. They are not replaced with custom-drawn versions. *(My call.)*
- **Replaces:** `forceLightTheme()` in `lib/theme.ts`. The navigation theme and the status bar follow the chosen theme. `app.config.ts` sets `userInterfaceStyle: "light"`; the builder must make sure the setting can actually switch to Dark on Android, changing the config if needed. That means a new native build.

## Scope

- **Every screen under `mobile/src/app`:** owner, manager, front desk, trainer and member tabs, every pushed screen, More and its sub-screens, auth (login, OTP, invite), choose gym, and modals and sheets.
- **Shared components:** `screen.tsx`, `band-header.tsx`, `blocks.tsx`, `ui.tsx`, `status-chip.tsx`, `gym-header.tsx`, `progress-chart.tsx`, `lock-screen.tsx`, and the `home`, `shop`, `studio` and `follow-ups` component folders.
- **Tab layouts** and the root `_layout.tsx` (status bar, navigation theme, theme loading).

## Testing and proof

- **Unit tests:**
  - the derived gym colours (`fill`, `mark`, `accent`, `onFill`) meet their contrast targets in both themes for `#E0CE3A`, `#0A3D12`, `#EA580C`, `#4338CA` and the fallback `#ea580c`;
  - every `ink`/`muted` token passes 4.5:1 on `page`, `card` and `subtle` in both themes;
  - with nothing saved the theme is Dark, and a saved Light comes back after a restart;
  - the Appearance choice saves and applies.
- The existing jest suite stays green. Tests that pin old colours, such as `tint-text.test.tsx` and its topic inks, are updated to the new rules, not deleted.
- **A check that no raw greys are left:** a test or lint script fails if `bg-white`, `bg-zinc-*` or `text-zinc-*` classes, or hex colours, remain in screens outside an allow-list. The builder proposes the allow-list in the plan (live video, media players, camera or QR overlays and similar always-dark views), and it stands unless the owner objects. *(My call.)*
- **Phone check:** one release APK at the very end, after every screen is restyled. There is no early test APK (the owner's choice, 2026-12-28). Building and installing it needs their go-ahead. Because the owner sees nothing on the phone until then, the builder checks each phase without a phone build: the jest suite, tsc, eslint, and the raw-grey check all pass.

## Left to the builder

- How the token values reach NativeWind (Tailwind `theme.extend.colors` with `var()`, and `global.css` blocks for light and dark), and the exact class names, as long as screens use names and not hex values.
- How weights map to the custom font on Android.
- The order of the work and how it is split into phases. Suggested: foundations, then staff, member, trainer, and shared/auth screens, as in the colourful plan.
- Small layout calls on screens the mockup does not show, following the rules above.

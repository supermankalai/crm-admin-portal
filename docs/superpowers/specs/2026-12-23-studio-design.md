# GymPilot Studio — design

Member-app roadmap part 4 (1 Gym shop, 2 Home, 3 Online plan payments: all deployed; **4 Studio**).
Branch `feat/studio`, cut from `main` at 30e39ed. Mockup: the "GymPilot member app" artifact,
https://claude.ai/artifact/5qJeE7PZdcpiixjZg9cbJj (Studio and OwnerStudio artboards). Where this
document and the mockup differ, this document wins.

## Intent

GymPilot Studio is a library of exercise videos inside the member app. It is **not sold to
members**. Its job is to sell things that are:

1. **Longer gym memberships.** Members whose plan includes Studio (the gym ticks which plans,
   typically 6 and 12 months) watch every clip. Everyone else gets one free clip per group and an
   **Upgrade my gym plan** button that opens the Renew sheet from part 3. "Take the 6-month plan and
   get the whole video library" is the pitch gym owners will use.
2. **Higher GymPilot plans.** Studio is a feature of a GymPilot platform plan, like the shop and
   online payments, so GymPilot earns from gyms.

Because members never pay for videos, there is no in-app purchase and no Apple/Google billing.

Success: a member on a monthly plan opens Studio from Home, watches the free Barbell Bench Press
clip, taps a locked clip, taps **Upgrade my gym plan**, buys the 6-month plan online, and Studio
opens fully. The owner sees "members with Studio" go up and which clips are watched most.

## The videos

- **The user owns these videos** (confirmed 2026-12-23). They live in
  `C:\superkalai\exercise (whitout watermark)\exercise (whitout watermark)`.
- 677 mp4 files, 656 MB. Two sets: `men/` (11 groups) and `girl/` (the same 11 groups plus `mix`).
  Group folder names are inconsistent in case (`abs` vs `Abs`). There is also a `.DS_Store`.
- Each clip is a 4–12 second exercise demonstration loop in 1920×1080, named after the exercise,
  for example `men/chest/Barbell Bench Press.mp4`. A few are much larger (up to 22 MB).
- Members have **no gender field**, so the app shows a **Men / Women** switch (the `girl` set is
  shown as "Women").

## Goals

- Members browse clips by body-part group, switch Men / Women, and play clips full screen, looping.
- Eligible members play everything; others play one free clip per group, and locked clips lead to
  the Renew sheet.
- Gym owner (web admin) turns Studio on, ticks which plans include it, and sees simple numbers.
- GymPilot admin turns Studio on per platform plan.
- Clips are stored on GymPilot's own server; a locked clip cannot be played by copying a link.
- A Studio row on member Home.

## Non-goals

- Linking clips to exercises in trainers' workout plans (the user chose "Studio only for now"; a
  later part).
- Gyms uploading their own videos. The library is one shared catalogue for all gyms.
- Selling videos, video subscriptions, in-app purchases.
- Search, favourites, playlists, follow-along workouts, sound, captions.
- A web (browser) Studio for members. Studio is in the member app only.
- Offline downloads.
- A GymPilot-admin screen to manage clips. Clips are managed by the import script (below).
- Studio settings in the staff mobile app. Web admin only.

## Anti-goals (a failure even if it works)

- A locked clip that plays for anyone who has its URL, or a link that works forever.
- Studio slowing down GymPilot for gyms (the videos share the app server).
- Members being asked to pay for videos in the app.
- Studio showing to members of a gym that didn't turn it on, or whose GymPilot plan lacks it.

## Approaches considered

**Where clips are stored and served** (the user chose option 1):

1. **On the existing GymPilot server (chosen).** Clips sit under the server's storage directory;
   GymPilot hands the app a link that works for a few minutes. No extra cost: the disk is 20% used
   (39 GB free), clips shrink to roughly 150–250 MB at 720p, and each play is about 0.5 MB, so the
   droplet's monthly transfer covers millions of plays. Can move to option 2 later without an app
   change, because the app always asks GymPilot for the link.
2. DigitalOcean Spaces + CDN with signed links. Faster at scale and no load on the server, but
   about $5 a month, another service and another key.
3. Rejected: putting the clips in the app download (hundreds of MB, can't be locked); YouTube or
   Vimeo (watchable outside GymPilot, their branding).

**Scope** (the user chose option 1): Studio as its own library now; linking clips to workout
plans later.

## Who can watch what (decided)

A member **has Studio** when all are true:

1. The gym's GymPilot plan has the Studio feature (`featureStudio`).
2. The gym has turned Studio on.
3. The member has a membership with status ACTIVE that has not ended yet (it is running today **or
   starts later**), whose plan is currently ticked "Includes Studio". The user chose this
   (2026-12-23): online renewals start the day after the current membership ends, so a monthly
   member who buys the 6-month plan with 20 days left must get Studio the moment they pay, not in
   20 days. Cost, accepted: they get Studio up to about a month before the new plan starts.
   The "Unlocked by your … plan · until <date>" line uses the latest end date among the qualifying
   memberships.

If 1 or 2 is false, Studio is invisible to that gym's members: no Home row, no screen, and the API
says the feature is not available (the existing 402 / feature-not-in-plan pattern).

If 1 and 2 are true but 3 is false, the member sees Studio with one free clip per group playable and
every other clip locked. When the plan ends, Studio locks again until they renew.

A FROZEN membership does not count (my call: frozen means the member paused, and Studio follows the
gym membership). Unticking a plan removes Studio from members on that plan immediately (my call:
simplest rule, the owner's choice; cost: a member who bought a plan "with Studio" can lose it if the
owner changes their mind).

The tick is a flag on the membership plan itself (`includesStudio`), read live every time; there is
no snapshot on the membership.

The free clip in each group is the same for every gym. There is one free clip **per group per set**:
11 in Men, 12 in Women (including Mix). The import marks them (below).

## Member app

**Home row.** When the gym has Studio on (1 and 2 above), Home gets a **GymPilot Studio** row below
the shop link: title, "677 exercise videos" (the real count), a line saying either "Unlocked by your
6-month plan" (using the member's plan name) or "Free with longer plans", and a few clip thumbnails.
Tapping opens Studio.

**Studio screen** (a premium, dark look, as in the mockup):

```
GymPilot Studio                    [ Men | Women ]
Unlocked by your 6-Month plan · until 12 Jun 2027        (eligible)
  — or —
1 free video in each group. Get them all with a longer plan.  [Upgrade my gym plan]

Chest (32)                                         See all
[thumb ▶ free] [thumb 🔒] [thumb 🔒] [thumb 🔒] →
Back (71)                                          See all
...
```

- Groups are listed in a fixed order: Chest, Back, Shoulders, Biceps, Triceps, Forearms, Abs,
  Hips, Calves, Trapezius, Cardio, Mix (Women only). Each group shows its clip count and a
  horizontal row of thumbnails; **See all** opens a grid of that group.
- A clip tile shows its thumbnail and name. Free clips show a "Free" tag for members without
  Studio. Locked clips show a lock.
- Tapping a playable clip opens a full-screen player: the clip loops, no sound, with the exercise
  name and group. Close returns to where they were.
- Tapping a locked clip opens a small sheet: "Included with longer plans at <gym name>" and
  **Upgrade my gym plan**, which opens the existing Renew sheet (part 3). If the gym sells nothing
  online, the Renew sheet already shows the desk instead.
- The Men / Women choice is remembered on the phone.
- After a successful online renewal, Studio refreshes so the clips unlock without restarting.

**Playback.** The app asks GymPilot for a clip's play link when the member taps it. The link works
for a short time (minutes) and only for that clip. Thumbnails are not secret and can be served
openly (my call: a still frame reveals nothing worth protecting, and open thumbnails cache well).

Video playback needs a native video module (`expo-video` for Expo SDK 57), so this part needs a
new APK, as parts 1–3 already do.

## Gym owner (web admin)

A **Studio** page in the gym's settings area, shown only when the gym's GymPilot plan has Studio.
If the plan lacks it, a short "Studio is part of a higher GymPilot plan" message is shown instead
(same pattern as the other plan features).

- **Show Studio to members** switch.
- **Plans that include Studio**: a tick per active membership plan. When Studio is first turned on,
  plans of 180 days or longer start ticked (my call, matching "6 and 12 months suggested").
  Owners can tick any plan.
- **This month**: members who have Studio now (each member counted once, however many memberships
  they hold); clips played this month; top 5 clips this month.
  ("Upgrades from Studio", shown in the mockup, is left out: it needs purchase attribution. My
  call.)

Who can change it: the same permission as other gym settings that affect selling (the builder picks
the existing permission that guards plan editing).

## GymPilot admin

A **Studio** feature tick on platform plans, next to Shop and Online payments (`featureStudio`).
Seed: off for Starter, on for Growth and Pro (my call, like online payments).

## The catalogue and the import

- One shared catalogue for all gyms, stored in the database (not per gym): clip id, set
  (MEN / WOMEN), group, name, whether it is the group's free clip, position, duration, file keys for
  the video and thumbnail, and whether it is shown.
- Names come from file names without the extension, as they are (e.g. "Cable Lying Fly, Flat Bench
  Cable Fly"). Group names are normalised to the fixed list above.
- **Free clip per group**: the import marks the first clip of each group by name, unless a small
  list file in the repo names a different one (my call; the user can edit that list).
- **Import script** (run by a developer, idempotent):
  1. Reads the folder, ignores non-mp4 files.
  2. Converts each clip to 720p H.264 mp4 without sound, web-optimised so playback starts before the
     whole file arrives, and makes a thumbnail image from a frame in the middle of the clip.
  3. Puts the results in the server's storage area and upserts catalogue rows keyed by set + group +
     name. Clips removed from the folder are marked hidden, not deleted.
  Converting runs on the developer's PC with an npm-supplied ffmpeg binary (a dev dependency), so
  nothing is installed on the server. The converted files and a manifest are copied to the server
  over the existing `fitcrm-server` SSH access, and the catalogue import runs there. Like any
  deploy, copying to production happens only with the user's go-ahead (my call).
- Adding clips later = put them in the folder and run the import again.

## Delivery on the server

- Files are stored outside `public/`, under the existing storage directory, in a shared `studio/`
  area (not under a gym id).
- The app domain is served by nginx directly (no Cloudflare proxy in front, checked 2026-12-23), so
  video range requests are not affected by a CDN.
- The play link points at GymPilot; GymPilot checks the link's signature and expiry, then lets nginx
  send the file (so range requests and seeking work and Node does no streaming work). In
  development, without nginx, GymPilot serves the file itself.
- The member asks for a play link through the mobile API; GymPilot checks the rules in "Who can
  watch what" before giving one. A free clip gets a link for any member of a Studio gym.
- Each play request is recorded (gym, member, clip, time) for the owner's numbers.

## Constraints

- Follow the project's existing patterns: `gymAction` for web actions, `mobileRoute` and the shared
  contract for the mobile API, the plan-feature flags, Postgres row-level security for per-gym data
  (the play records are per gym; the catalogue is global and read-only to gyms).
- Next.js 16 conventions (read `node_modules/next/dist/docs/` first). Never run `db:seed` on the
  dev or prod database; migrations via `npm run db:migrate`.
- iPhone: members are never asked to pay for videos; the unlock path is a gym membership
  (a real-world service), which part 3 already sells through the gym's Razorpay. Known risk: Apple
  review may object to locked digital content that unlocks through an outside purchase. If it does,
  the iPhone app can hide the Upgrade button and just say "Included with longer plans at your gym",
  without an app redesign.
- Nginx config changes go in `deploy/nginx/fitcrm.conf`; the user applies server config changes.

## Left to the builder

- Table and column names, API paths, exact link lifetime (a few minutes) and signing method.
- The ffmpeg settings and where conversion runs.
- Thumbnail size and format; grid layout details within the mockup's look.
- How the Renew sheet is opened from Studio, and how Studio refreshes after a purchase.
- Which existing permission guards the owner's Studio page.

## Calls I made (for the user to check)

| Call | Why |
|---|---|
| Upcoming paid membership unlocks Studio now | The user's choice |
| FROZEN memberships don't get Studio | Studio follows the active gym membership |
| Unticking a plan removes Studio at once | Simplest rule; owner's choice |
| Free clip = first by name per group, overridable by a list | Needs no admin screen |
| Plans ≥180 days start ticked | "6 and 12 months suggested" |
| Thumbnails served openly | Nothing to protect; caches well |
| No "upgrades from Studio" number | Needs purchase attribution |
| Seed: Studio on for Growth and Pro | Same as online payments |
| Owner settings on web only | Matches parts 1–3 owner setup |

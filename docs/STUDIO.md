# GymPilot Studio

GymPilot Studio is a library of exercise videos in the member app. There are 677 short clips that loop and play without sound, grouped by body part, in a Men set and a Women set.

Members never pay for videos. Studio is a reason to buy a longer gym membership, and for gyms to move to a higher GymPilot plan. The design is in `docs/superpowers/specs/2026-12-23-studio-design.md`.

## Who sees what

Studio shows in a gym's member app only when **all** of the following are true:

1. The gym's GymPilot plan includes **GymPilot Studio**. Turn it on in *Admin → Plans*. It is on for Growth and Pro in the test data.
2. The gym switched on **Show Studio to members** on its *Studio* page.
3. The catalogue has clips, which means the import has run (see "Adding or replacing clips" below).

When Studio is visible, what a member can play depends on their membership:

| Member | What they get |
|---|---|
| Has a membership that is running today, or paid and starting later, on a plan ticked **Includes Studio** | Every clip. Studio says "Unlocked by your <plan> plan · until <date>". |
| Anyone else, including frozen, expired or unticked plans | One free clip per group. Every other clip shows a lock and the message "Included with longer plans at <gym>". **Upgrade my gym plan** opens the Renew sheet. |

Some details:

- A paid plan that starts later unlocks Studio straight away. Online renewals start the day after the current plan ends, so without this a member would pay and still see locks.
- Unticking a plan takes Studio away from members on that plan immediately.
- The free clip in each group is the same for every gym.

## Gym owner setup

*Studio* is in the side menu for owners and managers (`plans.manage`):

- **Show Studio to members**: the on/off switch. The first time it is turned on, active plans of 180 days or longer are ticked automatically.
- **Plans that include Studio**: tick or untick any plan. Ticked plans also show a *Studio* badge on *Membership plans*.
- **This month**: members who have Studio now, videos played, and the five most watched clips. "This month" follows the gym's time zone.

## Member app

- **Home** gets a *GymPilot Studio* row showing the number of videos, whether the member's plan unlocks it, and a few thumbnails.
- The **Studio** screen opens from that row, at `/more/studio`. It shows a Men / Women switch (the app remembers the choice), one row per group with *See all*, and a full-screen player.
- After an online renewal, Studio refreshes, so clips unlock without restarting the app.
- Playback uses `expo-video`, so members need a **new APK**.

## How videos are served

- Files live under `STORAGE_DIR/studio/videos/` and `STORAGE_DIR/studio/thumbs/`, outside `public/`.
- When a member plays a clip, GymPilot checks they're allowed, records the play, and returns a link that only works for 5 minutes. A copied link stops working after that, and a locked clip never gets a link.
- **Production:** GymPilot checks the link, then hands the file to nginx with `X-Accel-Redirect`, so Node does no video streaming.
  - `deploy/nginx/fitcrm.conf` has this block in each app `server` block:

    ```nginx
    location /_studio-files/ {
        internal;
        alias /srv/fitcrm/storage/studio/videos/;
        types { video/mp4 mp4; }
        add_header Cache-Control "private, max-age=300";
    }
    ```

  - The server `.env` needs this line:

    ```
    STUDIO_ACCEL_PREFIX=/_studio-files/
    ```

  - The `alias` must be the server's `STORAGE_DIR` followed by `/studio/videos/`.
  - Reload nginx after editing it: `sudo nginx -t && sudo systemctl reload nginx`.
- **Development:** without `STUDIO_ACCEL_PREFIX`, GymPilot streams the file itself, with Range support so seeking works.
- **Thumbnails** are not secret. They are served openly at `/api/studio/thumbs/<clipId>` and cached for a day.

## Adding or replacing clips

The clip folder is laid out as `<set>/<group>/<Exercise name>.mp4`:

- the set folder is `men` or `girl`;
- the group folder is Chest, Back, Shoulders, Biceps, Triceps, Forearms, Abs, Hips, Calves, Trapezius, Cardio or Mix (any capitalisation);
- the file name becomes the clip's display name.

Other files, such as `.DS_Store`, are ignored.

1. **Convert on your PC.** ffmpeg comes with the project, so there's nothing to install. This makes 720p videos with no sound, thumbnails, and `manifest.json`. Clips already converted are skipped.

   ```
   npm run studio:convert -- "C:\superkalai\exercise (whitout watermark)\exercise (whitout watermark)" studio-out
   ```

2. **Copy to the server.** Remove any earlier copy first. Otherwise `scp` nests the new folder inside the old one, and step 3 imports the old manifest:

   ```
   ssh fitcrm-server "rm -rf /tmp/studio-out"
   scp -r studio-out fitcrm-server:/tmp/
   ```

3. **Import on the server.** This copies the files into storage and updates the catalogue:

   ```
   ssh fitcrm-server "sudo -iu fitcrm bash -lc 'cd /srv/fitcrm/app && npm run studio:import -- /tmp/studio-out'"
   ```

The import is safe to run again:

- clips are matched by set, group and name;
- clips missing from the manifest are **hidden**, not deleted, and come back if they're imported again;
- adding clips later means putting them in the folder and repeating steps 1–3.

`studio-out/` is git-ignored.

## Changing a group's free clip

By default, the free clip in each group is the first one alphabetically. To choose a different one, edit `scripts/studio-free-clips.json` with the set, the group and the clip's exact name:

```json
{ "MEN/CHEST": "Barbell Bench Press", "WOMEN/ABS": "Crunch Floor (female)" }
```

Then run the import again (step 3).

## Troubleshooting

| What happens | Why |
|---|---|
| Studio doesn't show in the app | Check that the plan flag is on, the gym's switch is on, and the import has run. Members with an old APK never see it. |
| A clip shows a lock for a member on a long plan | The plan isn't ticked on the *Studio* page, the membership is frozen, or it has ended. |
| A video link returns 404 | The link is older than 5 minutes (the app asks for a new one on each tap), or the clip was hidden. |
| A video won't play in production | The nginx `alias` path doesn't match `STORAGE_DIR/studio/videos/`, `STUDIO_ACCEL_PREFIX` is missing, or nginx wasn't reloaded. |
| Thumbnails are blank | The import's copy step didn't run, or `STORAGE_DIR` differs between the import and the app. |

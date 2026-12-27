# Biometric attendance (eSSL devices)

Members, and later staff, punch in with a fingerprint or face at an eSSL terminal. The app
records each punch as attendance and keeps members with expired memberships off the door.

Responsibilities are split like this:

- **On the device's own menu, the gym:**
  - wires the door or turnstile, on models that have one;
  - sets up a blocked access group once (see decision 5);
  - can still add users and enroll fingers and faces by hand.
- **The app:**
  - receives punches;
  - adds a member to the device and opens its enroll screen when staff press "Add fingerprint";
  - keeps members who may not train out: it moves them to the blocked group (or removes them,
    on a device set to remove), and lets them back in after renewal;
  - checks the device's user list once a day.

eSSL terminals are ZKTeco hardware sold under another name. In "cloud server" mode the device
makes HTTP calls to us itself, so the gym opens no ports and runs no software on a PC.

Where the code lives:

| What | Where |
|---|---|
| Protocol, PIN and access rules | `packages/shared/src/domain/biometric.ts` |
| Device endpoints | `src/app/iclock/*` |
| Services | `src/server/services/biometric/` |
| Owner screens | Settings → Devices, the "Fingerprint" block on the member page, and the "No fingerprint" members filter |

## How the device talks to us

The gym configures the device once: *Comm → Cloud Server Setting → server address = the app's
domain, port 80, "Enable domain name" on, HTTPS off*. The device then calls these fixed paths.
The `/iclock/` prefix is built into the firmware. Some firmware (the F22 among them) adds
`.aspx` to each path, so `/iclock/cdata.aspx`, `getrequest.aspx` and `devicecmd.aspx` reach the
same handlers.

| Call | Purpose | Our reply |
|---|---|---|
| `GET /iclock/cdata?SN=…` | The device starts up | Its options: upload stamps, `Realtime=1`, and `TransFlag` asking for punches and user changes only. We also queue one `DATA QUERY USERINFO` |
| `POST /iclock/cdata?SN=…&table=ATTLOG` | Punches: `PIN \t yyyy-MM-dd HH:mm:ss \t status \t verify …` | `OK` once stored |
| `POST /iclock/cdata?SN=…&table=OPERLOG` (or `USERINFO`) | Users added or changed on the device, and the answer to a user query | `OK`. We read `USER PIN=… Name=… Pri=… Grp=…`, and from `FP` lines only `PIN` and `FID`. Templates, faces and photos are dropped unparsed |
| `GET /iclock/getrequest?SN=…&INFO=…` | Poll, every ~10–30 s | Queued commands (see "Commands" below), or `OK` |
| `POST /iclock/devicecmd?SN=…` | Command results: `ID=<seq>&Return=<code>` | `OK` |
| `GET /iclock/ping` | Reachability check during long uploads | `OK` |

**Failures and retries.** A device we don't admit gets `403`, and an error gets `500`. In both
cases the device keeps its punches and retries, so nothing is lost while the internet, the
subscription or the server is down.

**Device clock.** The clock is local time with no zone, so we read it in the gym's time zone. We
never set the device's time zone; the device keeps the clock the gym set on it.

## Decisions

1. **No biometric data reaches the database.**
   - `TransFlag` doesn't ask for fingerprint, face or photo uploads.
   - If a device sends them anyway, those lines are dropped while parsing.
   - We keep only each device user's PIN, display name, access group, admin flag and the
     numbers of the finger slots in use (0–9), never a template.

2. **Devices are registered to a location, by serial number.**
   - Owners and managers add a device under Settings → Devices.
   - A serial number belongs to one gym across the whole platform.
   - Each call admits the device only if all of these hold:
     - it is registered and turned on, at an active location;
     - the gym's plan includes `featureBiometricDevices`;
     - the gym isn't read-only;
     - the call comes from the allowed IP, if one is set.
   - Rejected calls are rate-limited per IP.

3. **PINs.**
   - A member's device ID is their member number. The member page shows it.
   - IDs above 900000 are staff (part 2); until then their punches are kept as `STAFF`.
   - An ID that matches nobody is listed as **"Device users not linked to anyone"**. An owner
     links it to a member (`BiometricLink`). Its punches from the last 30 days then become
     check-ins.

4. **A punch becomes a normal check-in** (`CheckIn.method = BIOMETRIC`, no staff member).
   - It is judged by the membership rules on the day of the punch, at the device's location,
     and timed at the punch itself, so a backlog lands correctly.
   - Every punch is kept in `DevicePunch`, unique per (device, PIN, time), with its outcome:
     - `CHECKED_IN` or `DENIED`: a check-in was recorded;
     - `DUPLICATE`: the same result within 2 minutes;
     - `UNLINKED`: the ID matches nobody;
     - `STAFF`: a staff ID (part 2);
     - `FUTURE`: more than 10 minutes ahead;
     - `BEFORE_SETUP`: older than the device's registration minus a day.
   - "Denied – expired" shows in red in the check-in log and on the member's attendance.

5. **Members who may not train are kept out, in one of two modes per device.**
   - The device opens the door on its own, so the app must change the user on the device.
   - **Block mode (recommended): a blocked group.** The member is moved to an access group
     with no time period (`Grp=<blockGroup>`, e.g. 100). The device answers "Invalid time
     period", the gate stays shut, and **their fingerprint stays on the device**. Moving them
     back to the normal group (`allowGroup`, usually 1) lets them in at once. Verified on an
     F22 (see "Real-device results"). The gym creates the group once on the device: *Access
     Control → Access Group*, an unused number, no time period. Because nothing is erased, the
     door follows the same rules as the desk: out when the check-in rules don't allow the
     member today (expired after the grace days, cancelled, frozen, not started, no plan).
   - **Delete mode (`blockGroup` empty): removal.** `DATA DELETE USERINFO` works on all
     eSSL/ZKTeco firmware but **erases their fingerprint and face**. Only members whose last
     membership ended (or was cancelled) more than the grace days ago go out; frozen and new
     members stay, as removing them would erase a fingerprint enrolled minutes earlier. After
     renewal they are added back and marked **"enroll again"**; their next punch or enrollment
     clears the mark.
   - Expiry dates and personal time zones in the user record are **not** enforced by the F22,
     so neither is used.
   - **The decision** is `doorDecision()` in the shared domain. In order:
     1. removal off for the device (attendance only) → always in;
     2. a deleted member → removed, in both modes;
     3. the member's door override: `ALWAYS_ALLOW` → in, `BLOCKED` → out;
     4. block mode → the check-in rules; delete mode → the expiry rule above.
   - **Door override.** Owners and managers can set a member to Automatic, Always allow or
     Block now, with an optional reason (200 characters), on the member page. It applies on
     every device at its next call and is audited (`member.door_access`).
   - **Never touched:** device admins (`Pri` ≠ 0), staff IDs (900000 and up), and IDs linked
     to nobody.
   - **When.** The comparison runs while the device polls, at most every 2 minutes. Someone
     moved back by hand on the device is corrected at the next comparison after the daily check.
   - **Safety.**
     - If one comparison would take out (block or remove) more than max(5, 10% of the users
       the device lets in), nothing is taken out. Blocked users don't count, so a device full
       of blocked ex-members doesn't loosen the hold. Unblocks and restores still go ahead. Owners and
       managers get a `DEVICE_REVIEW` alert and confirm the list under Settings → Devices. The
       confirmation is valid for 30 minutes. This also catches switching a device from delete
       mode to block mode, which takes frozen and no-plan members out at once.
     - A command the device refuses leaves that user alone for 24 hours.
     - A command with no answer is resent after 10 minutes, at most 3 times, then given up.
   - Keeping members out can be turned off per device.
   - Overdue invoices never block the door.

6. **Device status.**
   - Every call updates `lastSeenAt`. A device is shown offline after 10 minutes without a
     call.
   - `DEVICE_OFFLINE` alerts owners and managers once per outage, when the device has been
     silent for 30 minutes while its location has been open for at least 30 minutes.
   - The device page shows firmware, user count, last punch, how members are kept out (and how
     many are blocked or removed now), users waiting to enroll again, commands waiting to be
     sent, and a warning when the device clock is more than 5 minutes off.

7. **Database access for device calls.**
   - `/iclock` has no signed-in user. `app_device_lookup(serial)` (`SECURITY DEFINER`) finds
     the device, then the call runs `withDevice` (`app.device_id` plus the gym).
   - `app_is_current_device()` checks that device is active and belongs to that gym. The
     device context then has these RLS rights:
     - read and write its own `DeviceUser`, `DevicePunch` and `DeviceCommand` rows, and its own
       `AccessDevice` row;
     - read `BiometricLink`, `Member`, `Membership`, `MembershipFreeze` and `CheckIn` in its
       gym;
     - insert `CheckIn` only with method `BIOMETRIC`, no staff member, at its own location.
   - The app role can't delete devices, punches or commands.

8. **Enrolling from the app.**
   - Staff with `checkin.perform` (owner, manager, front desk) press **Add fingerprint** on the
     member page. A member whose device ID is linked by hand to someone else can't be enrolled
     until they get their own ID. The app queues `ADD_USER` (only when the member isn't on the device) and
     `ENROLL_FINGER` with the lowest free finger slot (0–9). The device opens its enroll
     screen; the member presses the same finger 3 times.
   - Members kept out are added in the blocked group, so they can enroll but the gate stays
     shut until they may train. A delete-mode device refuses them instead.
   - **Refused when:** the device hasn't called in for 2 minutes; the member is a trial
     visitor or deleted; another enrollment on that device is still open (one at a time per
     device); all 10 slots are used. Pressing again for the same member returns the open one.
   - **Lifetime.** An enroll request still waiting 2 minutes after it was made, or sent with no
     answer for 3 minutes, fails. It is never resent, so a device that comes back online later
     doesn't open the enroll screen by surprise.
   - **Results.** `Return=0` → enrolled: the slot is recorded and "enroll again" cleared.
     `Return=6` → "Not finished: no finger in time, or cancelled on the device". Any other code
     → "The device refused (code n)". Both failures offer "Try again".
   - The member card asks for the status every 2 seconds while the device waits, showing a
     60-second countdown, and refreshes when it finishes. Audit: `device.enroll_start`.
   - **Header button.** The member page header (every tab, beside Renew) shows the same state:
     **Add biometric** opens a dialog (pick the device when the gym has more than one or the
     only one is offline, then the countdown, then "Biometric added" or "Not finished" with
     Try again); **Adding…** with the time left while the device waits; **Biometric added**
     (green) with a menu for another finger, door access and the fingerprint card;
     **Biometric blocked** (red) when the member is kept out on any device. The header and the
     card share one status check, so an enrollment started in either place shows in both.
     Staff without `checkin.perform` see the added and blocked states only.

9. **Daily user check.**
   - At a poll where the last user query is over 20 hours old and the device's local hour is
     1–4 (or it is over 48 hours old), the app queues `DATA QUERY USERINFO`.
   - `USER` lines update name, group, admin flag and when the user was last seen, and correct
     drift: blocked but listed in the normal group → active (a blocked user listed in an
     earlier blocked group number stays blocked); active but listed in it →
     blocked; removed but listed → active. The next comparison then decides again.
   - `FP` lines record which finger slots are used (PIN and FID only).
   - When the query finishes, users the device didn't list (and that existed before the query
     was sent) are marked removed. Members who may train are then added back and marked
     "enroll again".

10. **"No fingerprint" filter.** With the feature and at least one active device, the members
    list shows a "No fingerprint" chip: active members with no enrolled user on any active
    device. Enrolled means on the device (not removed), not waiting to enroll again, and with a
    known finger slot or at least one punch.

## Commands

| Kind | Line sent | Queued by |
|---|---|---|
| `QUERY_USERS` | `DATA QUERY USERINFO` | the first call after start-up, and the daily check |
| `REMOVE_USER` | `DATA DELETE USERINFO PIN=p` | the comparison (delete mode, or deleted members) |
| `RESTORE_USER` | `DATA UPDATE USERINFO PIN=p\tName=n\tPri=0\tGrp=<allow>` | the comparison (back in after a removal) |
| `BLOCK_USER` | `DATA UPDATE USERINFO PIN=p\tName=n\tPri=0\tGrp=<block>` | the comparison |
| `UNBLOCK_USER` | `DATA UPDATE USERINFO PIN=p\tName=n\tPri=0\tGrp=<allow>` | the comparison |
| `ADD_USER` | `DATA UPDATE USERINFO PIN=p\tName=n\tPri=0\tGrp=g` | Add fingerprint |
| `ENROLL_FINGER` | `ENROLL_FP PIN=p\tFID=f\tRETRY=3\tOVERWRITE=0` | Add fingerprint |

The group is fixed when the command is queued, so a settings change doesn't alter a command
that is already waiting. Each is sent as `C:<seq>:<line>`.

Device user states: `ACTIVE`, `BLOCKING` → `BLOCKED`, `UNBLOCKING` → `ACTIVE`, `REMOVING` →
`REMOVED`, `RESTORING` → `ACTIVE`. A failed command goes back to the previous state.

## Data

```
AccessDevice   gym, location, serialNumber (unique), name, allowedIp?, removeExpired, removeGraceDays,
               blockGroup? (1–999; empty = delete mode), allowGroup (default 1, ≠ blockGroup),
               removalHeldAt/Count, removalApprovedAt, firmware, userCount, lastSeenAt, lastIp,
               lastPunchAt, clockSkewSeconds, attlogStamp, operlogStamp, usersQueriedAt,
               accessSyncedAt, nextCommandSeq, isActive
DeviceUser     device, pin, name, access ACTIVE|REMOVING|REMOVED|RESTORING|BLOCKING|BLOCKED|UNBLOCKING,
               needsEnroll, fingerIds (0–9), grp?, isAdmin, seenAt?, removedAt, syncFailedAt, lastPunchAt
BiometricLink  gym, pin (unique), member (unique), createdBy
DevicePunch    device, pin, punchedAt, verifyType, outcome, member?, checkIn?
DeviceCommand  device, seq (unique per device), kind QUERY_USERS|REMOVE_USER|RESTORE_USER|ADD_USER|
               ENROLL_FINGER|BLOCK_USER|UNBLOCK_USER, pin, name, grp?, fid? (0–9),
               status QUEUED|SENT|DONE|FAILED, attempts, returnCode
Member         … doorAccess AUTO|ALWAYS_ALLOW|BLOCKED, doorAccessNote? (≤ 200), doorAccessSetAt?
```

No fingerprint or face template is stored: `fingerIds` holds slot numbers only.

## Parts

1. **Done: device link, member check-ins, removing expired members.**
   - Migrations `20261022090000_biometric_devices` and `20261022090100_biometric_function_grants`.
   - The `/iclock` endpoints.
   - Settings → Devices: setup steps, add and edit, status, held removals, unlinked IDs.
   - "Device ID" on the member page.
   - `DEVICE_OFFLINE` and `DEVICE_REVIEW` alerts.
   - Tests: `tests/unit/biometric-domain.test.ts` and `tests/integration/biometric.test.ts`.
2. **Done: enrolling from the app and the blocked group.**
   - Migration `20261227130000_biometric_enroll_block`.
   - The `.aspx` routes, the daily user check, enrollment, block mode, door overrides.
   - The member page "Fingerprint" block, the device settings choice, the "No fingerprint"
     filter.
   - Tests: `tests/unit/biometric-validation.test.ts` and
     `tests/integration/biometric-enroll.test.ts`, plus the files above.
3. **Staff attendance.**
   - Staff numbers (PIN = 900000 + number).
   - `StaffAttendance` (first in and last out per day).
   - Reports → Staff attendance with CSV.
   - The `STAFF` punches already stored count from the start.

## Real-device results

Checked on 2026-12-27 on an eSSL F22 (ZLM60_TFT, firmware 8.0.4.3, fingerprint only) through a
throwaway receiver, with one test user:

- Paths end in `.aspx`. Polls every 10–30 s; a punch arrives about 5 s later as
  `PIN\tyyyy-MM-dd HH:mm:ss\t0\t1\t0\t…` in device local time.
- `DATA UPDATE USERINFO` and `DATA DELETE USERINFO` answer `Return=0` within a second.
- `ENROLL_FP` opens the enroll screen. `Return=0` arrives only after the finger is enrolled;
  `Return=6` after about 60 s with no finger, or on ESC. The device then pushes an `FP` line
  (template, dropped) and `OPLOG 6`.
- `DATA QUERY USERINFO` returns `USER` lines (with `Grp` and `Pri`) and every `FP` line, in
  chunks, despite `TransFlag`.
- `Grp` set to a group with no time period → "Invalid time period", gate shut, fingerprint
  kept; back to `Grp=1` → let in at once. Refused punches are not reported to the server.
- `Expires`/`EndDatetime` and a personal time zone are stored but not enforced.

Still to check: other models' firmware, re-enrolling over a used slot, and deleting one finger.

## Deployment

The reverse proxy must pass **plain HTTP on port 80 for `/iclock/*`** to the app, because most
eSSL firmware can't use HTTPS in cloud server mode. Every other path keeps redirecting to HTTPS.

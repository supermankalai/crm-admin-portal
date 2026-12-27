# Biometric: enroll from the app, block without deleting

Status: approved in chat on 2026-12-27 ("go with blocked group, start building").
Builds on part 1 (docs/BIOMETRIC_ATTENDANCE.md).

## Why

Today the front desk walks to the eSSL device, opens its menu, types the member's number and
enrolls the finger there. When a plan ends, the app deletes the member from the device, which
erases their fingerprint, so every renewal means another trip to the device.

The owner asked for:

- an "add to biometric" button on the member screen;
- the device opens its enroll screen by itself;
- the device tells the app when enrollment worked, and the app marks it done;
- members whose plan has ended are kept out of the gate every day;
- any other biometric features that make sense.

## What a real device proved (eSSL F22, firmware 8.0.4.3, 2026-12-27)

| Command or event | Result |
|---|---|
| `DATA UPDATE USERINFO PIN=…\tName=…\tPri=0` | `Return=0` in about 1 s |
| `ENROLL_FP PIN=…\tFID=0\tRETRY=3\tOVERWRITE=0` | The device opens its enroll screen. `Return=0` arrives only after the finger is enrolled (about 60 s). `Return=6` on a 60 s timeout or ESC |
| After enrollment | The device pushes an `FP PIN=… FID=0 Size=… Valid=1 TMP=…` line and `OPLOG 6` |
| `Grp=100` (a group with no time period) | "Invalid time period". The gate stays shut and the fingerprint is kept |
| `Grp=1` | Let in again at once, with no new enrollment |
| `Expires` / `EndDatetime`, personal `TZ` | Stored but **not enforced** |
| `DATA QUERY USERINFO` | `USER` lines (`PIN, Name, Pri, Passwd, Card, Grp, TZ, …`) in chunks of 128, then every `FP` line, then the command result |
| Paths | `/iclock/cdata.aspx`, `/iclock/getrequest.aspx`, `/iclock/devicecmd.aspx` |
| Refused punches | Not sent to the server |

## Approaches considered

- **A. Blocked group. Picked by the owner.**
  - Members who should be kept out move to a device group that has no time period. Their
    fingerprint stays on the device.
  - When they renew, they move back and are let in at once.
  - Each device needs that group set up once from its own menu. A device without one falls back
    to B.
- **B. Delete from the device.** This is today's behaviour. It works with no setup, but every
  renewal means enrolling again.
- **C. Keep fingerprint copies on our server and send them back after renewal.** Rejected.
  Storing biometric data is a DPDP risk, and part 1 decided never to store it.

## Goals

1. **"Add fingerprint" on the member page.** The device opens its enroll screen, and the page
   follows along live: sending, waiting for finger with a countdown, enrolled, not finished
   (with Retry), or failed.
2. **Add another finger** as a backup (finger slots 0–9).
3. **Block mode on each device.**
   - Members who may not train today are moved to the blocked group.
   - Members who may train are moved back to the normal group.
   - The device falls back to today's delete mode when no blocked group is set.
4. **Owner overrides on a member:** "Always allow" and "Block now".
5. **Daily re-check.** Once a day the app asks each device for its user list and corrects drift:
   - someone moved between groups by hand on the device;
   - someone deleted by hand on the device.
6. **A "No fingerprint" filter in the members list:** active members not enrolled on any device.
7. **Accept the `.aspx` paths** used by the F22.
8. **Device settings:** the blocked group, the normal group, and on-screen setup steps.

## Non-goals

- Staff attendance (part 2).
- Face enrollment from the app. `ENROLL_BIO` hasn't been tested on hardware, and the owner's
  device reads fingers only. Face devices still get "add to device" and the status, and faces
  are enrolled from the device menu.
- Creating groups or time periods on the device over the network (untested).
- Showing that a blocked member tried the door. The device doesn't report refused punches.
- Copying fingerprints between devices. A gym with two devices enrolls on each.
- Blocking automatically for overdue dues. The owner uses "Block now" instead, and part 1's
  rule "overdue invoices never block the door" stays.

## Anti-goals (failures even if it "works")

- Fingerprint templates are stored anywhere of ours. On `FP` lines we read only `PIN` and
  `FID`.
- The app changes a device admin (`Pri` ≠ 0), a staff PIN or a PIN that matches nobody.
- The enroll screen pops up on the device minutes or hours after someone asked for it.
  Enroll requests expire and are never resent.
- A data mistake locks everyone out. The bulk hold now counts blocks as well as removals.

## Design

### Device settings (`AccessDevice`)

- `blockGroup Int?` (1–999). Null means **delete mode**, which is today's behaviour.
- `allowGroup Int @default(1)` (1–999), and it must differ from `blockGroup`.
- The form asks "How are members kept out?" with two choices:
  - "Move them to a blocked group (keeps their fingerprint)". This is recommended. It shows the
    group number, the normal group (usually 1) and setup steps: on the device, *Access Control →
    Access Group*, pick an unused group number (e.g. 100) and leave it with no time period; then
    test by blocking a member and punching ("Invalid time period" means it works).
  - "Remove them from the device (they enroll again after renewal)".
- Changing these settings sets `accessSyncedAt = null`, as other setting changes already do.

### Who is kept out, per device: `doorDecision`

A pure function in `packages/shared/src/domain/biometric.ts`. It returns `"in"`, `"out"` or
`"delete"`. Rules are checked in this order:

1. If the device's `removeExpired` setting is off, the app never changes users (attendance only),
   and the result is always `"in"`.
2. A deleted member gives `"delete"` in both modes. Their fingerprint shouldn't outlive their
   record.
3. A member override of `ALWAYS_ALLOW` gives `"in"`. An override of `BLOCKED` gives `"out"`.
4. **Block mode:** `"out"` when the check-in rules don't allow the member today. That covers:
   - expired, once more than the grace days have passed;
   - cancelled;
   - frozen;
   - not started yet;
   - no membership.

   Blocking keeps the fingerprint, so part 1's reason for leaving frozen and new members alone
   no longer applies. The door now follows the same rules as the desk.
5. **Delete mode:** part 1's `shouldRemoveFromDevice`, unchanged. Only expired (after grace)
   and cancelled members go out.

What happens on the device:

- `"out"` means blocking in block mode and removing in delete mode.
- `"delete"` always means removing.
- Device users with `isAdmin` are never planned.

### Commands

| Kind | Line sent | Queued by |
|---|---|---|
| `QUERY_USERS` | `DATA QUERY USERINFO` | the first hello (as today), and now once a day |
| `REMOVE_USER` | `DATA DELETE USERINFO PIN=p` | the sync (delete mode, or deleted members) |
| `RESTORE_USER` | `DATA UPDATE USERINFO PIN=p\tName=n\tPri=0\tGrp=allow` | the sync (back in after a delete) |
| `BLOCK_USER` | `DATA UPDATE USERINFO PIN=p\tName=n\tPri=0\tGrp=block` | the sync |
| `UNBLOCK_USER` | `DATA UPDATE USERINFO PIN=p\tName=n\tPri=0\tGrp=allow` | the sync |
| `ADD_USER` | `DATA UPDATE USERINFO PIN=p\tName=n\tPri=0\tGrp=g` | staff starting an enrollment |
| `ENROLL_FINGER` | `ENROLL_FP PIN=p\tFID=f\tRETRY=3\tOVERWRITE=0` | staff starting an enrollment |

`DeviceCommand` gains `grp Int?` and `fid Int?`. The group is fixed when the command is queued,
so a later settings change doesn't alter a command that is already waiting.

### Device user state (`DeviceUser`)

- `access` gains `BLOCKING`, `BLOCKED` and `UNBLOCKING`.
- New columns:
  - `fingerIds Int[]`: finger slots seen in `FP` lines or enrolled by us;
  - `grp Int?`: the group last reported by the device;
  - `isAdmin Boolean`: `Pri` ≠ 0;
  - `seenAt DateTime?`: when the device last listed this user.

The sync works from the stored access state:

| State | `"in"` | `"out"` in block mode | `"out"` in delete mode, or `"delete"` |
|---|---|---|---|
| ACTIVE | nothing | BLOCK_USER → BLOCKING | REMOVE_USER → REMOVING |
| BLOCKED | UNBLOCK_USER → UNBLOCKING | nothing | REMOVE_USER → REMOVING |
| REMOVED | RESTORE_USER → RESTORING | nothing | nothing |
| …ING states | wait for the result | wait | wait |

Results:

- A BLOCK that works sets BLOCKED. An UNBLOCK that works sets ACTIVE.
- A failure goes back to the previous state and sets `syncFailedAt`, so the user is left alone
  for 24 hours (as today).

**Bulk hold.**
- If one sync would take more than `bulkRemovalLimit` users out (blocks and removals together),
  everything that takes people out is held until an owner confirms.
- Unblocks and restores always go ahead.
- The `DEVICE_REVIEW` alert and the held list say "blocked or removed".

### Enrollment

- **Who:** `checkin.perform`, i.e. owner, manager and front desk. The gym must have the biometric
  feature and must not be read-only.
- **Refused when:**
  - the device is off, or hasn't called in the last 2 minutes ("The device looks offline…");
  - the member is deleted, or is a trial visitor;
  - in delete mode, the member would be removed again at once ("Renew their membership first.
    This device removes members whose plan has ended.");
  - another enrollment on the same device is still in progress ("The device is busy with
    another enrollment…");
  - all 10 finger slots are used.
- **Commands queued:**
  - `ADD_USER` first, when the member isn't on the device (no DeviceUser, or REMOVED). Its group
    is `blockGroup` when `doorDecision` says out, otherwise `allowGroup`. The page says "They
    stay blocked until they renew."
  - Then `ENROLL_FINGER` with the lowest free slot in 0–9.
  - The gym's devices get `accessSyncedAt = null`.
  - Audit `device.enroll_start`.
- **Lifetime:**
  - An `ENROLL_FINGER` still QUEUED 2 minutes after creation fails without a code ("the device
    didn't pick it up").
  - A SENT one with no answer 3 minutes after it was sent fails ("the device didn't answer").
  - These commands are never resent.
  - `ADD_USER` uses the normal resend rules.
- **Results:**
  - `0` → DONE. The slot is added to `fingerIds`, `needsEnroll` is cleared, and a missing
    DeviceUser row is created.
  - `6` → "Not finished: no finger in time, or cancelled on the device".
  - Any other code → "The device refused (code n)".
  - Both failures show a Retry button.
  - An `ADD_USER` that works creates or updates the DeviceUser (state from its group,
    `seenAt = now`).
- **Live status.** The member card polls a read-only action every 2 s while an enrollment is
  pending. When it finishes, the card refreshes the page.

### Member page card: "Fingerprint"

- It replaces part 1's "Device ID" item, on the member's **Overview** tab, so the desk sees it
  right after adding a member.
- It shows:
  - the device ID (PIN);
  - one row per active device with its state:
    - Not on this device;
    - Enrolled · 2 fingers · last punch …;
    - Blocked (plan ended / frozen / no plan / blocked by owner);
    - Being blocked / unblocked;
    - Removed (delete mode);
    - Needs a finger;
  - "Add fingerprint", or "Add another finger" when they already have one.
- **Door access**, for `members.edit` (owners and managers):
  - Automatic (follows membership), Always allow, or Block now;
  - an optional reason of up to 200 characters;
  - audit `member.door_access`; the gym's devices sync on their next call.
- **Data:** `Member.doorAccess` (enum AUTO | ALWAYS_ALLOW | BLOCKED, default AUTO),
  `doorAccessNote String?`, `doorAccessSetAt DateTime?`.

### Daily re-check

- **When.** At a poll where `usersQueriedAt` is older than 20 hours and the device's local hour
  is 1–4, or it is older than 48 hours, the app queues `QUERY_USERS` (unless one is already
  waiting) and stamps `usersQueriedAt`.
- **`USER` lines** set `name`, `grp`, `isAdmin` and `seenAt`, and correct drift:
  - BLOCKED but listed outside the blocked group → ACTIVE;
  - ACTIVE but listed in the blocked group → BLOCKED;
  - REMOVED but listed → ACTIVE (already true today).

  The next sync then decides again.
- **`FP` lines:** only PIN and FID are read, and the FID is added to `fingerIds`.
- **A full `QUERY_USERS` that returns 0** marks as gone every ACTIVE or BLOCKED user who wasn't
  listed (`seenAt` and `createdAt` both before the command was sent): REMOVED, `fingerIds`
  cleared. The usual restore and "enroll again" flow then follows for members who may train.

### Members list: "No fingerprint"

- A chip shown when the gym has the feature and at least one active device.
- It lists active members (the "active" status filter) with no enrolled device user on any
  active device.
- Enrolled means: the user resolves to the member, `access` isn't REMOVED or REMOVING,
  `needsEnroll` is false, and either `fingerIds` isn't empty or there is a `lastPunchAt`.

### `.aspx` paths

`src/app/iclock/{cdata,getrequest,devicecmd}.aspx/route.ts` re-export the existing handlers.
nginx already passes `/iclock/*`.

## Data changes (one migration)

- New enum values: `DeviceCommandKind` (ADD_USER, ENROLL_FINGER, BLOCK_USER, UNBLOCK_USER) and
  `DeviceUserAccess` (BLOCKING, BLOCKED, UNBLOCKING).
- New enum `MemberDoorAccess`.
- New columns, as above.
- CHECK constraints:
  - groups between 1 and 999, and `blockGroup <> allowGroup`;
  - `fid` between 0 and 9;
  - every `fingerIds` value between 0 and 9;
  - `doorAccessNote` at most 200 characters.
- No new tables. The RLS policies are row-based, so the device and app roles reach the new
  columns through the policies they already have. The grants are re-applied by `db:migrate`.

## Testing

- **Unit:**
  - command lines for every kind;
  - `USER`/`FP` parsing (Grp, Pri, FID, no TMP);
  - `doorDecision` in both modes and with overrides;
  - free finger slot;
  - enrollment status wording.
- **Integration (test DB, through the `/iclock` routes):**
  - the enroll flow, success and code 6;
  - stale enroll expiry, and no resend;
  - one enrollment at a time;
  - prospects and expired members refused in delete mode;
  - block and unblock on expiry and renewal;
  - frozen members blocked in block mode;
  - overrides;
  - admins untouched;
  - the bulk hold counts blocks;
  - daily query and drift correction;
  - missing users detected;
  - the `.aspx` routes;
  - the "No fingerprint" filter;
  - delete mode unchanged.
- **Live:** the exact lines the app builds are replayed on the owner's F22 through the throwaway
  lab receiver, with one test PIN only. The F22 is never pointed at GymPilot, because it serves
  another gym's CRM.

## Left to the builder

Component layout, wording details, file split inside `src/server/services/biometric/`, and test
names.

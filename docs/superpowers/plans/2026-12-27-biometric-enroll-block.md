# Biometric enroll and block Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** From the member page, staff can enroll a fingerprint on an eSSL device, and the device
reports back when enrollment is done. Members who may not train are moved to a "blocked group" on
the device instead of being deleted, and a daily user-list check keeps the device in step.

**Architecture:**
- New command kinds (`ADD_USER`, `ENROLL_FINGER`, `BLOCK_USER`, `UNBLOCK_USER`) travel through the
  existing ADMS command queue.
- A pure `doorDecision()` in the shared domain decides in, out or delete for each device user.
  The existing 2-minute sync turns that decision into commands.
- The member page gets a client "Fingerprint" card. It polls a read-only action while an
  enrollment is pending.

**Tech Stack:** Next.js 16 App Router, React 19, Prisma 7 (Postgres, RLS), Zod, Vitest (unit and
integration projects), Tailwind 4 with shadcn/ui.

**Spec:** `docs/superpowers/specs/2026-12-27-biometric-enroll-block-design.md`

## Global Constraints

- No fingerprint or face template is stored. On `FP` lines only `PIN` and `FID` are read.
- The app never changes a device admin (`Pri` ≠ 0), a staff PIN (≥ 900000) or an unlinked PIN.
- Device groups are 1–999. `allowGroup` defaults to 1. `blockGroup` is null in delete mode, and
  must differ from `allowGroup`.
- Finger slots are 0–9 and the enroll line is exactly
  `ENROLL_FP PIN=<pin>\tFID=<fid>\tRETRY=3\tOVERWRITE=0`.
- User lines are exactly `DATA UPDATE USERINFO PIN=<pin>\tName=<name>\tPri=0\tGrp=<grp>`.
- Enroll requests:
  - fail if still QUEUED 2 minutes after creation;
  - fail if SENT with no answer 3 minutes after sending;
  - are never resent.
- `Return=0` means enrolled and `Return=6` means "not finished". Any other code means the device
  refused.
- Enrolling needs `checkin.perform`. Door overrides need `members.edit`. Device settings need
  `settings.manage`.
- No new tables. Run migrations with `npm run db:migrate` and never seed. Dev data stays.
- `doorAccessNote` is at most 200 characters.
- UI copy is sentence case with plain verbs, and has no "→" in buttons.

## Review Focus

1. **A device that is offline when someone presses "Add fingerprint".** The enroll screen must
   not pop up later, when the device comes back. Pinned in Task 3 (expiry before hand-out) and
   Task 5 (refused when offline).
2. **Switching an existing device from delete mode to block mode.** Every frozen and no-plan
   member on it becomes "out" at once. The bulk hold must catch this rather than lock them out
   silently. Pinned in Task 4.
3. **A member the device lists as an admin (`Pri=14`), whose plan has expired.** They must not be
   touched. Pinned in Task 4.
4. **A full user query whose answer omits users we know.** Only users last seen before the query
   was sent are marked gone. A user added by `ADD_USER` after the query was sent must stay.
   Pinned in Task 3.
5. **Two staff pressing "Add fingerprint" for different members on the same device.** The second
   gets "busy", not a second enroll screen. Pinned in Task 5.

---

### Task 1: Shared domain rules

**Files:**
- Modify: `packages/shared/src/domain/biometric.ts`
- Test: `tests/unit/biometric-domain.test.ts`

**Interfaces:**
- Produces:
  - `type DeviceCommandKind = "QUERY_USERS" | "REMOVE_USER" | "RESTORE_USER" | "ADD_USER" | "ENROLL_FINGER" | "BLOCK_USER" | "UNBLOCK_USER"`
  - `commandLine(seq: number, cmd: { kind: DeviceCommandKind; pin?: string | null; name?: string | null; grp?: number | null; fid?: number | null }): string`.
    The group falls back to 1 when null, for RESTORE rows queued before this change.
  - `type ParsedUser = { pin: string; name: string; grp: number | null; isAdmin: boolean }`.
    `parseUserLines` fills `grp` from `Grp`, and sets `isAdmin` to `Pri` ≠ 0, with a missing
    `Pri` counting as 0.
  - `parseFingerLines(body: string): { pin: string; fid: number }[]`. It reads only lines that
    start `FP `, and only their `PIN` and `FID` (0–9).
  - `MAX_FINGERS = 10`, `freeFingerId(used: number[]): number | null` (lowest free slot in 0–9).
  - `MIN_GROUP = 1`, `MAX_GROUP = 999`.
  - `ENROLL_PICKUP_MS = 120_000`, `ENROLL_ANSWER_MS = 180_000`, `ENROLL_SCREEN_SECONDS = 60`,
    `DEVICE_READY_MS = 120_000`.
  - `type DoorOverride = "AUTO" | "ALWAYS_ALLOW" | "BLOCKED"`.
  - `doorDecision(i: { removeExpired: boolean; blockMode: boolean; deleted: boolean; override: DoorOverride; result: "ALLOWED" | "DENIED_EXPIRED" | "DENIED_FROZEN" | "DENIED_NO_MEMBERSHIP"; endedOn: DateString | null; today: DateString; graceDays: number }): "in" | "out" | "delete"`
  - `type EnrollState = "sending" | "waiting" | "done" | "not_finished" | "failed"`.
  - `enrollmentView(c: { status: "QUEUED" | "SENT" | "DONE" | "FAILED"; returnCode: number | null; sentAt: Date | null }, now: Date): { state: EnrollState; secondsLeft: number | null; message: string }`
  - `dailyUserQueryDue(lastQueriedAt: Date | null, now: Date, timeZone: string): boolean`

- [ ] **Step 1: Write failing unit tests** (new `describe` blocks in the existing file):
  - `commandLine`:
    - `BLOCK_USER {pin:"7",name:"Ravi K",grp:100}` gives `C:5:DATA UPDATE USERINFO PIN=7\tName=Ravi K\tPri=0\tGrp=100`;
    - `UNBLOCK_USER` with grp 1 gives `…Grp=1`;
    - `RESTORE_USER` with grp null gives `…Grp=1`;
    - `ENROLL_FINGER {pin:"7",fid:2}` gives `C:9:ENROLL_FP PIN=7\tFID=2\tRETRY=3\tOVERWRITE=0`.
  - `parseUserLines("USER PIN=5\tName=A\tPri=14\tGrp=100\nPIN=6\tName=B\tPri=0")` gives
    `[{pin:"5",name:"A",grp:100,isAdmin:true},{pin:"6",name:"B",grp:null,isAdmin:false}]`.
  - `parseFingerLines("FP PIN=5\tFID=3\tSize=9\tValid=1\tTMP=SECRET\nFP PIN=x\tFID=1\nFP PIN=6\tFID=12\nFACE PIN=7\tFID=0")`
    gives `[{pin:"5",fid:3}]`, and `JSON.stringify` of the result doesn't contain `SECRET`.
  - `freeFingerId([])` is 0, `freeFingerId([0,1,3])` is 2, and `freeFingerId([0..9])` is null.
  - `doorDecision`:
    - `removeExpired` false gives "in", even when deleted;
    - deleted gives "delete" in both modes;
    - ALWAYS_ALLOW with DENIED_EXPIRED gives "in";
    - BLOCKED with ALLOWED gives "out";
    - block mode with DENIED_FROZEN gives "out";
    - block mode with DENIED_NO_MEMBERSHIP gives "out";
    - block mode with DENIED_EXPIRED ended yesterday and grace 3 gives "in";
    - delete mode with DENIED_FROZEN gives "in";
    - delete mode with DENIED_EXPIRED ended 5 days ago and grace 0 gives "out".
  - `enrollmentView`:
    - QUEUED gives state "sending";
    - SENT 20 s ago gives "waiting" with `secondsLeft` 40;
    - SENT 90 s ago gives "waiting" with `secondsLeft` 0;
    - DONE gives "done";
    - FAILED with code 6 gives "not_finished";
    - FAILED with code -1 gives "failed" and a message containing "code -1";
    - FAILED with code null and `sentAt` null gives "failed", message matching `/didn't pick it up/`;
    - FAILED with code null and `sentAt` set gives "failed", message matching `/didn't answer/`.
  - `dailyUserQueryDue` (zone Asia/Kolkata):
    - null gives true;
    - 21 h ago at 02:30 local gives true;
    - 21 h ago at 14:00 local gives false;
    - 49 h ago at 14:00 gives true;
    - 2 h ago at 02:30 gives false.
- [ ] **Step 2: Run and confirm the tests fail.**
  Run: `npx vitest run tests/unit/biometric-domain.test.ts`
  Expected: FAIL (missing exports).
- [ ] **Step 3: Implement the exports above** in `biometric.ts`. `doorDecision` in block mode is
  "out" when the result isn't ALLOWED. For DENIED_EXPIRED that is subject to grace via
  `shouldRemoveFromDevice`. Delete mode uses `shouldRemoveFromDevice` only. Update the file's
  header comment to say that FP lines yield PIN and FID only.
- [ ] **Step 4: Run and confirm the tests pass.** Same command. Expected: PASS.
- [ ] **Step 5: Commit** with `feat(biometric): domain rules for enroll and blocked group`.

### Task 2: Schema, migration, validation

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20261227130000_biometric_enroll_block/migration.sql`
- Modify: `packages/shared/src/validation/biometric.ts`
- Test: `tests/unit/biometric-validation.test.ts` (new)

**Interfaces:**
- Produces, in Prisma:
  - `AccessDevice.blockGroup Int?`, `AccessDevice.allowGroup Int @default(1)`;
  - `DeviceUser.fingerIds Int[] @default([])`, `grp Int?`, `isAdmin Boolean @default(false)`,
    `seenAt DateTime? @db.Timestamptz(3)`;
  - `DeviceCommand.grp Int?`, `fid Int?`;
  - `enum MemberDoorAccess { AUTO ALWAYS_ALLOW BLOCKED }`;
  - `Member.doorAccess MemberDoorAccess @default(AUTO)`, `doorAccessNote String?`,
    `doorAccessSetAt DateTime? @db.Timestamptz(3)`;
  - enum values: `DeviceCommandKind` += ADD_USER, ENROLL_FINGER, BLOCK_USER, UNBLOCK_USER, and
    `DeviceUserAccess` += BLOCKING, BLOCKED, UNBLOCKING.
- Produces, in Zod:
  - `deviceSchema` gains `blockGroup` (empty string becomes null, otherwise an int in 1–999) and
    `allowGroup` (int 1–999), with a refine: if `blockGroup` is set, it must not equal
    `allowGroup` (message "Use a different group from the normal one.", path `blockGroup`);
  - `enrollSchema = { memberId, deviceId }`;
  - `enrollStatusSchema = { commandId }`;
  - `doorAccessSchema = { memberId, access: z.enum(["AUTO","ALWAYS_ALLOW","BLOCKED"]), note }`,
    where `note` is trimmed, at most 200 characters, and empty becomes null.

- [ ] **Step 1: Write failing validation tests:**
  - `deviceSchema` accepts `blockGroup:""` as null and `blockGroup:"100"` as 100;
  - it rejects `blockGroup:"1"` together with `allowGroup:1`;
  - it rejects `blockGroup:"1000"`;
  - `doorAccessSchema` turns note `"  "` into null and rejects a note of 201 characters.
- [ ] **Step 2: Run** `npx vitest run tests/unit/biometric-validation.test.ts`. Expected: FAIL.
- [ ] **Step 3: Edit the schema and write the migration by hand.**
  - `ALTER TYPE … ADD VALUE` for each enum value, and `CREATE TYPE "MemberDoorAccess"`.
  - `ALTER TABLE … ADD COLUMN` for each column.
  - CHECK constraints:
    - `"AccessDevice_groups"`: `("blockGroup" IS NULL OR "blockGroup" BETWEEN 1 AND 999) AND "allowGroup" BETWEEN 1 AND 999 AND ("blockGroup" IS NULL OR "blockGroup" <> "allowGroup")`;
    - `"DeviceCommand_slots"`: `("fid" IS NULL OR "fid" BETWEEN 0 AND 9) AND ("grp" IS NULL OR "grp" BETWEEN 1 AND 999)`;
    - `"DeviceUser_fingers"`: `"fingerIds" <@ ARRAY[0,1,2,3,4,5,6,7,8,9]`;
    - `"Member_door_note"`: `"doorAccessNote" IS NULL OR char_length("doorAccessNote") <= 200`.
- [ ] **Step 4: Implement the validation changes.** Then run `npx prisma generate`, the unit
  test (expected: PASS) and `npm run db:migrate` against dev. Expected: the migration is applied
  and the grants are re-run.
- [ ] **Step 5: Check for drift.** Run
  `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script`
  against dev. Expected: the output is empty, or contains only the CHECK-free notice.
- [ ] **Step 6: Commit** with `feat(biometric): schema for enroll and blocked group`.

### Task 3: Device side (paths, results, user list, daily check)

**Files:**
- Create: `src/app/iclock/cdata.aspx/route.ts`, `src/app/iclock/getrequest.aspx/route.ts`,
  `src/app/iclock/devicecmd.aspx/route.ts`. Each re-exports the handlers of its sibling route.
- Modify: `src/server/services/biometric/protocol.ts`, `src/server/services/biometric/access.ts`
  (`applyCommandOutcome`)
- Test: `tests/integration/biometric-enroll.test.ts` (new; same harness as `biometric.test.ts`)

**Interfaces:**
- Consumes: Task 1's `parseUserLines`, `parseFingerLines`, `commandLine`, `ENROLL_PICKUP_MS`,
  `ENROLL_ANSWER_MS` and `dailyUserQueryDue`, and Task 2's columns.
- Produces: `applyCommandOutcome(tx, gymId, deviceId, cmd: { kind; pin; grp; fid; sentAt }, ok: boolean, now: Date)`.
  It handles every kind:
  - ADD_USER ok: upsert DeviceUser with access BLOCKED when `grp` equals the device's
    `blockGroup`, otherwise ACTIVE; `needsEnroll` true when the row is new; `grp`; `seenAt = now`.
  - ENROLL_FINGER ok: upsert DeviceUser with `fid` added to `fingerIds` and `needsEnroll` false.
  - BLOCK_USER: BLOCKED (with `grp`) on success, back to ACTIVE with `syncFailedAt` on failure.
  - UNBLOCK_USER: ACTIVE on success, back to BLOCKED with `syncFailedAt` on failure.
  - RESTORE_USER also stores `grp`.
  - QUERY_USERS ok, when the command has no PIN: users with access ACTIVE or BLOCKED and
    (`seenAt` < `sentAt`, or `seenAt` null and `createdAt` < `sentAt`) become REMOVED, with
    `removedAt = now` and `fingerIds = []`.

- [ ] **Step 1: Write failing integration tests.** Use the device harness from
  `biometric.test.ts`: `hello`, `poll`, `upload`, `results`, `answer`. Set the device's
  `lastSeenAt` as needed.
  - `"/iclock/cdata.aspx, getrequest.aspx and devicecmd.aspx work like the plain paths"`: hello
    returns the options, and polls answer.
  - `"user lines record group, admin flag and when they were seen"`: upload
    `USER PIN=1\tName=A\tPri=0\tGrp=1`, `USER PIN=9\tName=Boss\tPri=14\tGrp=1` and
    `FP PIN=1\tFID=2\tTMP=SECRET`. Expect pin 1 to have `grp` 1, `fingerIds [2]` and `seenAt`
    set, pin 9 to have `isAdmin` true, and nothing containing SECRET.
  - `"a user listed in the blocked group is BLOCKED; one listed outside it again is ACTIVE"`.
    The device has `blockGroup` 100.
  - `"a full user query marks users it didn't list as gone, but not ones added after it was sent"`.
    Seed a DeviceUser with `seenAt` an hour ago, and one created after the query was sent. Answer
    the query with 0. Expect the first REMOVED with `fingerIds []`, and the second untouched.
  - `"the user list is asked for again once a day"`: set `usersQueriedAt` 49 h ago, poll, and
    expect `DATA QUERY USERINFO` in the reply and `usersQueriedAt` updated.
  - `"an enroll result 0 records the finger; 6 records not finished"`. Queue ADD_USER plus
    ENROLL_FINGER rows directly (as owner db, through `queueCommand`). Poll and expect both
    lines. Answer 0 and check DeviceUser `fingerIds [0]`. Repeat with 6: the status is FAILED
    with `returnCode` 6.
  - `"an enroll request the device didn't pick up in 2 minutes is dropped, and one never answered is not resent"`.
    The first is created 3 minutes ago and still QUEUED: the poll reply doesn't contain
    ENROLL_FP, and the status is FAILED. The second was SENT 4 minutes ago: it is FAILED and not
    in the reply.
- [ ] **Step 2: Run** `npx vitest run --project integration tests/integration/biometric-enroll.test.ts`.
  Expected: FAIL.
- [ ] **Step 3: Implement the device side.**
  - The routes re-export: `export { GET, POST } from "../cdata/route";` and likewise for the
    others.
  - `recordUsers` takes `ParsedUser` and FP lines; applies the drift rule against the device's
    `blockGroup`; sets `seenAt`.
  - In `devicePoll`, before choosing due commands:
    - expire ENROLL_FINGER rows that are QUEUED and older than `ENROLL_PICKUP_MS`, or SENT and
      older than `ENROLL_ANSWER_MS`, setting them to FAILED;
    - exclude ENROLL_FINGER from resends;
    - queue the daily QUERY_USERS when `dailyUserQueryDue` says so and none is QUEUED or SENT.
  - `deviceResults` passes `grp`, `fid` and `sentAt` to `applyCommandOutcome`.
- [ ] **Step 4: Run the new file and `tests/integration/biometric.test.ts`.** Expected: PASS.
  The old test's RESTORE line now ends `\tPri=0\tGrp=1`; update that expectation.
- [ ] **Step 5: Commit** with `feat(biometric): device side for enroll, groups and daily user check`.

### Task 4: Sync with blocked group, overrides and admins

**Files:**
- Modify: `src/server/services/biometric/access.ts` (`SyncDevice`, `planDeviceAccess`,
  `syncDeviceAccess`), and `protocol.ts` (select `blockGroup` and `allowGroup` for the sync)
- Modify: `src/server/notifications/index.ts`: the `deviceReviewText` wording becomes "blocked or
  removed"
- Test: `tests/integration/biometric-enroll.test.ts`

**Interfaces:**
- Consumes: `doorDecision` (Task 1); `Member.doorAccess`; DeviceUser `isAdmin`.
- Produces:
  - `type SyncDevice` gains `blockGroup: number | null; allowGroup: number`.
  - `type AccessPlan = { block: Entry[]; unblock: Entry[]; remove: Entry[]; restore: Entry[] }`,
    where `Entry = { pin: string; memberId: string; name: string }`.
  - `syncDeviceAccess` returns `{ removed: number; blocked: number; unblocked: number; restored: number; held: number }`.
  - `resolvePins` returns `doorAccess` on `PinMember`.

- [ ] **Step 1: Write failing tests** (a `describe("blocked group")`, with the device on
  `blockGroup` 100):
  - an expired member on the device gets `DATA UPDATE USERINFO PIN=…\tName=…\tPri=0\tGrp=100`;
    after answer 0 the state is BLOCKED; after renewal and a forced sync the line has `Grp=1`;
    after answer 0 the state is ACTIVE with `needsEnroll` false;
  - frozen and no-membership members are blocked;
  - `doorAccess` ALWAYS_ALLOW on an expired member gives no command, and BLOCKED on an active
    member blocks them;
  - an admin (`isAdmin`) with an expired plan gives no command;
  - a deleted member in block mode gets `DATA DELETE USERINFO`;
  - six "out" members, mixing blocks and removals, are held, with `removalHeldCount` 6; after
    `approveRemovals` they are sent;
  - in delete mode (`blockGroup` null) a frozen member is left alone (part 1's behaviour).
- [ ] **Step 2: Run the file.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The plan follows the spec's state table.
  - Hold everything that takes people out (block plus remove) when it exceeds
    `bulkRemovalLimit(onDevice)` and isn't approved.
  - Count `onDevice` over ACTIVE, RESTORING, BLOCKED, BLOCKING and UNBLOCKING.
  - Queue commands with `grp` set from the device.
- [ ] **Step 4: Run both integration files.** Expected: PASS.
- [ ] **Step 5: Commit** with `feat(biometric): block and unblock with the device's blocked group`.

### Task 5: Staff services (enroll, status, door access, settings)

**Files:**
- Modify: `src/server/services/biometric/devices.ts`
- Test: `tests/integration/biometric-enroll.test.ts`

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces:
  - `startEnrollment(ctx, input: { memberId: string; deviceId: string }, meta, now = new Date()): Promise<{ commandId: string; fid: number; blocked: boolean }>`
  - `enrollmentStatus(ctx, input: { commandId: string }, now = new Date()): Promise<{ state: EnrollState; secondsLeft: number | null; message: string }>`
  - `setDoorAccess(ctx, input: { memberId: string; access: DoorOverride; note: string | null }, meta): Promise<{ changed: boolean }>`
  - `memberDeviceAccess(ctx, memberId, now = new Date())`. It returns null when there is no
    feature, no active device or no `members.view`, and otherwise:
    `{ pin: string; linked: boolean; door: { access: DoorOverride; note: string | null }; devices: { deviceId: string; name: string; ready: boolean; blockMode: boolean; user: null | { access: DeviceUserAccess; needsEnroll: boolean; fingers: number; lastPunchAt: Date | null; removedAt: Date | null }; enrollment: null | { commandId: string; state: EnrollState; secondsLeft: number | null; message: string } }[] }`.
    The latest ENROLL_FINGER for the PIN is included only if it was created in the last 10
    minutes.
  - `saveDevice` stores `blockGroup` and `allowGroup`, and includes them in the audit.
  - `listDevices` counts include `blocked`.

- [ ] **Step 1: Write failing tests:**
  - `"front desk enrolls a member: the device gets the user then the enroll screen, and the card shows done"`:
    - make a front desk ctx (FRONT_DESK role) and set `lastSeenAt` to now;
    - `startEnrollment` makes the poll reply contain, in order,
      `DATA UPDATE USERINFO PIN=<n>\tName=…\tPri=0\tGrp=1` and
      `ENROLL_FP PIN=<n>\tFID=0\tRETRY=3\tOVERWRITE=0`;
    - `enrollmentStatus` reads "waiting";
    - after answer 0 it reads "done", and `memberDeviceAccess(...).devices[0].user.fingers` is 1;
    - an audit row `device.enroll_start` exists.
  - `"a second finger uses the next slot"`: FID=1, and no ADD_USER line.
  - `"busy, offline, trial visitor and deleted member are refused"`:
    - "busy" when another member's enroll is SENT on the same device less than 3 minutes ago;
    - offline when `lastSeenAt` is 5 minutes ago;
    - a prospect is refused;
    - a deleted member is refused.
  - `"delete mode refuses an expired member; block mode adds them into the blocked group"`:
    `/Renew their membership first/`; then with `blockGroup` 100 the ADD line has `Grp=100` and
    the result has `blocked: true`.
  - `"a trainer can't enroll; front desk can't change door access"`: rejects with a forbidden
    error.
  - `"door access is saved, audited, and syncs on the next poll"`: an owner sets BLOCKED with a
    note; there is a `member.door_access` audit; the poll reply blocks them.
- [ ] **Step 2: Run the file.** Expected: FAIL.
- [ ] **Step 3: Implement.**
  - Guards:
    - enroll and status need `checkin.perform`, the feature, and writable (status is read-only);
    - door access needs `members.edit` and writable.
  - Error copy, exactly:
    - offline: "The device looks offline. Check it's on and connected, then try again.";
    - busy: "The device is busy with another enrollment. Try again in a minute.";
    - trial visitor: "Make them a member before adding a fingerprint.";
    - delete-mode expired: "Renew their membership first. This device removes members whose plan has ended.";
    - all slots used: "All 10 finger slots are used on this device.".
  - `startEnrollment` and `setDoorAccess` set `accessSyncedAt = null` on the gym's active
    devices.
- [ ] **Step 4: Run all biometric integration files.** Expected: PASS.
- [ ] **Step 5: Commit** with `feat(biometric): enroll from the app and door access overrides`.

### Task 6: "No fingerprint" filter in the members list

**Files:**
- Modify: `packages/shared/src/validation/members.ts` (`MEMBER_STATUS_FILTERS` += `"nofinger"`)
- Modify: `src/server/services/members/shared.ts` (`statusWhere("nofinger")`: active now),
  `list.ts`, `overview.ts` (`FilterCounts.nofinger: number | null`)
- Create: `src/server/services/biometric/enrolled.ts`
- Modify: `src/app/g/[gymSlug]/members/members-browser.tsx` (chip "No fingerprint", only when
  the count isn't null)
- Test: `tests/integration/biometric-enroll.test.ts`

**Interfaces:**
- Produces: `enrolledMemberIds(tx: Tx, gymId: string): Promise<string[]>`, returning members
  enrolled on any active device, per the spec's definition. It also produces
  `fingerprintFilterAvailable(ctx): Promise<boolean>` (the feature plus at least one active
  device).

- [ ] **Step 1: Write a failing test**
  `"the No fingerprint filter lists active members not enrolled on any active device"`. Expect
  an active member with no DeviceUser to be listed; one with `fingerIds [0]` not listed; an
  expired one not listed; and the count to match. With no active devices, the count is null.
- [ ] **Step 2: Run the test.** Expected: FAIL.
- [ ] **Step 3: Implement.** `listMembers` and the counts add `{ id: { notIn: enrolled } }` when
  the status is `nofinger`.
- [ ] **Step 4: Run it, plus `tests/integration/members*.test.ts`.** Expected: PASS.
- [ ] **Step 5: Commit** with `feat(members): No fingerprint filter`.

### Task 7: Screens

**Files:**
- Create: `src/app/g/[gymSlug]/members/[memberId]/fingerprint-card.tsx` (client)
- Create: `src/app/g/[gymSlug]/members/[memberId]/biometric-actions.ts`: server actions
  `startEnrollmentAction`, `enrollmentStatusAction` and `setDoorAccessAction`, through
  `gymAction`.
- Delete: `src/app/g/[gymSlug]/members/[memberId]/device-access.tsx`
- Modify: `src/app/g/[gymSlug]/members/[memberId]/page.tsx`. Load `memberDeviceAccess` on the
  overview tab and add a "Fingerprint" `Block` after "Attendance". Remove the item from
  "Training and access".
- Modify: `src/app/g/[gymSlug]/settings/device-forms.tsx` and `devices-tab.tsx`. Add a "How are
  members kept out?" radio (blocked group / remove), the group inputs, the setup steps and the
  facts line.

**Interfaces:**
- Consumes: Task 5's `memberDeviceAccess` shape and the service functions.

- [ ] **Step 1: Build the card.**
  - One row per device: name; a state badge; detail text (fingers, last punch, why blocked).
  - Buttons: "Add fingerprint" or "Add another finger".
  - While enrollment is sending or waiting: a countdown ring and the message. The card polls
    `enrollmentStatusAction` every 2 s and calls `router.refresh()` when the state settles.
    Retry appears on not finished or failed.
  - A door access select for those who may edit: Automatic / Always allow / Block now, plus a
    note.
- [ ] **Step 2: Build the device form and the facts line.**
- [ ] **Step 3: Check types and lint.** Run `npx tsc --noEmit` and
  `npx eslint "src/app/g/[gymSlug]/members/[memberId]" "src/app/g/[gymSlug]/settings"`.
  Expected: clean.
- [ ] **Step 4: Check against the dev server.**
  - Start `npm run dev`.
  - Register a dev device, and drive it with requests built like the integration harness
    (hello, poll, results).
  - Take screenshots: the member card in each state, the settings form and the members chip.
  - Expected: no layout breaks at 390 px or 1440 px.
- [ ] **Step 5: Commit** with `feat(biometric): fingerprint card, door access and blocked group settings`.

### Task 8: Docs and full verification

**Files:**
- Modify: `docs/BIOMETRIC_ATTENDANCE.md`. Cover the decision 5 rewrite (two modes), the new
  commands and states, the daily check, enrollment, the data section, and the real-device
  results.

- [ ] **Step 1: Update the doc.**
- [ ] **Step 2: Run the full suite.** Run `npx tsc --noEmit`, `npx eslint src packages tests`,
  `npx vitest run --project unit` and `npx vitest run --project integration`. Expected: all
  green.
- [ ] **Step 3: Commit** with `docs(biometric): enroll from the app and blocked group`.
- [ ] **Step 4: Live check on the owner's F22,** with the owner present. Replay the exact lines
  `commandLine` builds (ADD_USER, ENROLL_FINGER, BLOCK_USER, UNBLOCK_USER, REMOVE_USER), through
  the throwaway lab receiver with one test PIN. Expected: Return 0 for each, "Invalid time
  period" while blocked, and the device restored to the other CRM afterwards.

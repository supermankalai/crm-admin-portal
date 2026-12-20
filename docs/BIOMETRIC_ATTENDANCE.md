# Biometric attendance (eSSL devices)

Members, and later staff, punch in with a fingerprint or face at an eSSL terminal. The app
records each punch as attendance and keeps members with expired memberships off the door.

Responsibilities are split like this:

- **On the device's own menu, the gym:**
  - adds users and enrolls fingerprints and faces;
  - wires the door or turnstile, on models that have one.
- **The app:**
  - receives punches;
  - removes members whose membership has expired from the device, and adds them back after
    renewal.

eSSL terminals are ZKTeco hardware sold under another name. In "cloud server" mode the device
makes HTTP calls to us itself, so the gym opens no ports and runs no software on a PC.

Where the code lives:

| What | Where |
|---|---|
| Protocol, PIN and access rules | `packages/shared/src/domain/biometric.ts` |
| Device endpoints | `src/app/iclock/*` |
| Services | `src/server/services/biometric/` |
| Owner screens | Settings → Devices, and "Device ID" on the member page |

## How the device talks to us

The gym configures the device once: *Comm → Cloud Server Setting → server address = the app's
domain, port 80, "Enable domain name" on, HTTPS off*. The device then calls these fixed paths.
The `/iclock/` prefix is built into the firmware.

| Call | Purpose | Our reply |
|---|---|---|
| `GET /iclock/cdata?SN=…` | The device starts up | Its options: upload stamps, `Realtime=1`, and `TransFlag` asking for punches and user changes only. We also queue one `DATA QUERY USERINFO` |
| `POST /iclock/cdata?SN=…&table=ATTLOG` | Punches: `PIN \t yyyy-MM-dd HH:mm:ss \t status \t verify …` | `OK` once stored |
| `POST /iclock/cdata?SN=…&table=OPERLOG` (or `USERINFO`) | Users added or changed on the device | `OK`. We read `USER PIN=… Name=…` and drop fingerprint, face and photo lines unparsed |
| `GET /iclock/getrequest?SN=…&INFO=…` | Poll, every ~10 s | Queued commands (`C:<seq>:DATA DELETE USERINFO PIN=…`, `C:<seq>:DATA UPDATE USERINFO PIN=…\tName=…\tPri=0`, …), or `OK` |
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
   - We keep only each device user's PIN and display name.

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
   - "Denied – expired" shows in red in the check-in log and on the member's attendance. The
     check-in page refreshes itself every 20 s when the gym has devices.

5. **Expired members are removed from the device.**
   - The device opens the door on its own, so the app must take them off it. Delete
     (`DATA DELETE USERINFO`) is the only revocation that works on all eSSL/ZKTeco firmware,
     and it **erases their fingerprint and face on the device**. No firmware has a reliable
     "disable but keep" command.
   - **Who is removed.** Only members whose last membership ended (or was cancelled) more
     than the device's *grace days* ago, plus deleted members. Frozen members, members whose
     membership hasn't started, and new members with none yet stay on the device. Removing
     them would erase a fingerprint enrolled minutes earlier.
   - **When.**
     - The comparison runs while the device polls, at most every 2 minutes.
     - After renewal the member is added back with their name (`DATA UPDATE USERINFO`) and
       marked **"enroll again"**. Their next punch clears the mark.
     - Someone added back by hand on the device who is still expired is removed again at the
       next comparison.
   - **Safety.**
     - If one comparison would remove more than max(5, 10% of the users on the device), nothing
       is removed. Owners and managers get a `DEVICE_REVIEW` alert and confirm the list under
       Settings → Devices. The confirmation is valid for 30 minutes.
     - A command the device refuses leaves that user alone for 24 hours.
     - A command with no answer is resent after 10 minutes, at most 3 times, then given up.
   - Removal can be turned off per device.
   - Overdue invoices never block the door.

6. **Device status.**
   - Every call updates `lastSeenAt`. A device is shown offline after 10 minutes without a
     call.
   - `DEVICE_OFFLINE` alerts owners and managers once per outage, when the device has been
     silent for 30 minutes while its location has been open for at least 30 minutes.
   - The device page shows firmware, user count, last punch, users waiting to enroll again,
     commands waiting to be sent, and a warning when the device clock is more than 5 minutes
     off.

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

## Data

```
AccessDevice   gym, location, serialNumber (unique), name, allowedIp?, removeExpired, removeGraceDays,
               removalHeldAt/Count, removalApprovedAt, firmware, userCount, lastSeenAt, lastIp,
               lastPunchAt, clockSkewSeconds, attlogStamp, operlogStamp, usersQueriedAt,
               accessSyncedAt, nextCommandSeq, isActive
DeviceUser     device, pin, name, access ACTIVE|REMOVING|REMOVED|RESTORING, needsEnroll,
               removedAt, syncFailedAt, lastPunchAt
BiometricLink  gym, pin (unique), member (unique), createdBy
DevicePunch    device, pin, punchedAt, verifyType, outcome, member?, checkIn?
DeviceCommand  device, seq (unique per device), kind QUERY_USERS|REMOVE_USER|RESTORE_USER, pin, name,
               status QUEUED|SENT|DONE|FAILED, attempts, returnCode
```

## Parts

1. **Done: device link, member check-ins, removing expired members.**
   - Migrations `20261022090000_biometric_devices` and `20261022090100_biometric_function_grants`.
   - The `/iclock` endpoints.
   - Settings → Devices: setup steps, add and edit, status, held removals, unlinked IDs.
   - "Device ID" on the member page.
   - `DEVICE_OFFLINE` and `DEVICE_REVIEW` alerts.
   - Tests: `tests/unit/biometric-domain.test.ts` and `tests/integration/biometric.test.ts`.
2. **Staff attendance.**
   - Staff numbers (PIN = 900000 + number).
   - `StaffAttendance` (first in and last out per day).
   - Reports → Staff attendance with CSV.
   - The `STAFF` punches already stored count from the start.

## Still to check on a real device

- The device accepts `DATA DELETE USERINFO` and `DATA UPDATE USERINFO` with `Return=0`. These
  are the forms documented by ZKTeco and used by working integrations, but firmware varies. If
  a model answers `-1002`, the member stays on the device and the app tries again a day later.
- The ATTLOG line format from the gym's model (some firmware adds fields; we read the first four).
- The device's `INFO` string, which gives the firmware and user count shown on the device page.

## Deployment

The reverse proxy must pass **plain HTTP on port 80 for `/iclock/*`** to the app, because most
eSSL firmware can't use HTTPS in cloud server mode. Every other path keeps redirecting to HTTPS.

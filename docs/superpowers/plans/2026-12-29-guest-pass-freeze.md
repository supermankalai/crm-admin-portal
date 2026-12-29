# Guest pass, referrals and freeze requests: implementation plan

> For agentic workers: executed inline (superpowers:executing-plans), commits per task on `feat/guest-pass-freeze`.

**Goal:** Members send guest passes and freeze requests from the app; staff approve freezes; referrers are rewarded.

**Spec:** docs/superpowers/specs/2026-12-29-guest-pass-freeze-design.md

## Global constraints

- **Branch and tests:**
  - Branch `feat/guest-pass-freeze`. Never stage the root `package.json` or untracked personal files.
  - Integration tests use the TEST database only. Never seed.
  - vitest runs from PowerShell; tsc and eslint run from Bash.
- **Data:** money stays minor units; dates are `DateString` in the gym's timezone.
- **Phone app:** new response fields are optional, so older APKs keep working.
- **Copy:** plain English, sentence case, no em dashes in copy.

## Review focus

1. Guest pass, when the number belongs to a member or an open lead: one neutral message, nothing revealed.
2. A member calling the SQL functions for another gym or member: the functions read both from the session only.
3. Approving a freeze whose start date has passed: it starts today and the length stays the same.
4. Two approvals or a double tap: only one freeze, because the request row is locked and checked to still be PENDING.
5. A reward given twice (two paid memberships, or a void and re-sell): blocked by `referralRewardAt`.

## Tasks

### Task 1: Domain rules

- **`packages/shared/src/domain/membership.ts`:**
  - `planFreezeFrom(m, policy, today, start, days, opts?: { allowOverLimit?: boolean })` returns
    `{ freezeStart, freezeEnd, newEndDate, overLimit }`.
  - `planFreeze` calls it with `start = today`.
  - Rules:
    - The plan allows freezing; `days` is between 1 and 90.
    - `start` is from today to today+30, and between the membership's `startDate` and `endDate`.
    - The membership is not cancelled or cancelling, and its state on `start` isn't expired or upcoming.
    - There is no overlap with existing freezes.
    - The days-left limit is waived when `allowOverLimit` is set, with `overLimit` true.
- **`packages/shared/src/domain/referral.ts`:**
  - `referralCode(firstName, memberNumber)`
  - `parseReferralCode(code)` returns `{ name, memberNumber } | null`.
- **`packages/shared/src/validation/guest-freeze.ts`:** zod schemas `guestPassInput`, `freezeRequestInput`,
  `declineFreezeInput` and `guestPassSettingsInput`.
- **`packages/shared/src/domain/notifications.ts`:**
  - Notification kinds FREEZE_REQUEST, FREEZE_APPROVED, FREEZE_DECLINED and REFERRAL_REWARD.
  - Texts: `freezeRequestText`, `freezeApprovedText`, `freezeDeclinedText`, `referralRewardText`.
  - FREEZE_REQUEST goes to OWNER and MANAGER.
- **Tests:** unit tests for each rule and for the code round trip.

### Task 2: Schema, migration, SQL functions

- **Prisma models and fields** as in the spec.
- **Migration:**
  - Enums, tables and the partial unique index on a pending request per membership.
  - **RLS on FreezeRequest:**
    - staff of the gym: select, insert and update;
    - members: select their own rows;
    - member actions: insert and update their own rows.
  - **RLS on GuestPass:** staff select; members select their own rows. No direct insert.
- **SQL functions:**
  - `app_guest_pass_create(...)` returns `created | closed | limit | taken`.
  - `app_member_referrals()` returns the invite list for the current member.
  - `app_join_form_submit` gets `p_ref_no int, p_ref_name text`.
- **Tests:** integration tests for the functions and RLS.

### Task 3: Server services

- **`src/server/services/members/freeze-requests.ts`:**
  - Member: `memberFreezeInfo`, `requestFreeze`, `cancelFreezeRequest`.
  - Staff: `pendingFreezeRequests`, `approveFreezeRequest`, `declineFreezeRequest`.
- **`src/server/services/marketing/guest-pass.ts`:** `memberReferrals`, `sendGuestPass`, `guestPassSettings`, `updateGuestPassSettings`.
- **`tracking.ts`:** the reward in `onMembershipSold`.
- **`join-form.ts`:** passes the referral code through.
- **Notifications:**
  - The scan creates FREEZE_REQUEST subjects for pending requests.
  - `entityHref` sends FreezeRequest to the member's page.
- **Tests:** integration tests.

### Task 4: API and routes

- **Contract and schemas:**
  - Member routes: `memberFreeze` (GET), `memberFreezeRequest` (POST), `memberFreezeCancel` (POST),
    `memberReferrals` (GET), `memberGuestPass` (POST).
  - Staff routes: `staffFreezeApprove` and `staffFreezeDecline`.
  - Existing responses gain optional fields: `staffAlerts.freezeRequests`, `memberHomeSummary.freezeRequest` and
    `staffFollowUps` items' `guestOf`.
- **Route files** under `src/app/api/mobile/v1/...`.
- **Tests:** contract tests.

### Task 5: Web

- **Lead forms page:** a "Guest passes and referrals" panel.
- **Member page:** a pending freeze request card with Approve and Decline.
- **Lead page:** the stop-reason label for GUEST_PASS.

### Task 6: Phone app

- **New screens:** `more/friends.tsx` (Bring a friend), `more/guest-pass.tsx` and `more/freeze.tsx`.
- **Member Home:** the plan card shows the pending state with Cancel request, plus a "Bring a friend" shortcut.
- **Entry points:** rows on More and a "Freeze my plan" button on Membership details.
- **Alerts:** a Freeze requests group.
- **Follow-ups:** the guest chip and a box saying whose guest it is.
- **Tests:** jest tests for each.

### Task 7: Docs

- `docs/MARKETING.md`: guest passes and referrals.
- `docs/MEMBERS.md`, or the closest existing doc: freeze requests.

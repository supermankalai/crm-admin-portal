# Member header actions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "Add biometric" and "Sell PT" buttons beside Renew on the member page, turning green ("Biometric added", "PT active") or red ("Biometric blocked") once done.

**Architecture:** Two pure functions in the shared domain decide each button's state from data the page already loads. A page-level client provider watches waiting enrolls once, so the Fingerprint card and the new header dialog read the same live status. The header reuses the existing enroll/door actions and the existing Sell PT package dialog.

**Tech Stack:** Next.js 16 App Router, React 19, Tailwind 4, shadcn/Radix (Dialog, DropdownMenu), lucide-react, Vitest.

**Spec:** docs/superpowers/specs/2026-12-27-member-header-actions-design.md

## Global Constraints

- No server, schema, permission or API changes; reuse `startEnrollmentAction`, `enrollmentStatusAction`, `setDoorAccessAction`, `SellPackageDialog`.
- Biometric header state order: adding > blocked > added > add > none.
- Labels exactly: "Add biometric", "Adding…", "Biometric added", "Biometric blocked", "Sell PT", "PT active", "Add another finger", "Change door access", "Show fingerprint card", "Sell another package", "Show PT packages".
- Enroll status is polled every 2 s by ONE watcher per command on the page; one toast per finished enroll.
- Phone (< sm): the two new buttons share their own row, each half width; Renew grows to fill its row.
- Page files export only default, `metadata` and route config.

## Review Focus

1. An enroll started from the card while the header shows (and the reverse): both show the same command and seconds; the "Fingerprint added" toast shows once.
2. A device ID linked to someone else (`takenBy`): no biometric header button at all.
3. Staff without `checkin.perform`: never "Add biometric" or "Adding…", no status polling; menus list only what they may do.
4. Two devices, one offline: the picker shows the offline one disabled; a gym with its only device offline opens the picker (disabled, with the hint) instead of starting.
5. Tabs other than Overview: both buttons work there; "Show fingerprint card" / "Show PT packages" land on the Overview blocks.

---

### Task 1: Header state functions

**Files:**
- Create: `packages/shared/src/domain/member-header.ts`
- Test: `tests/unit/member-header.test.ts`

**Interfaces:**
- Produces:
  - `type HeaderDevice = { deviceId: string; name: string; ready: boolean; user: { access: DeviceUserAccessState; needsEnroll: boolean; fingers: number } | null; enrollment: { commandId: string; state: EnrollState } | null }`
  - `biometricHeader(access: { takenBy: string | null; devices: HeaderDevice[] } | null, canEnroll: boolean): BiometricHeader | null` where `BiometricHeader = { kind: "adding"; deviceId: string; commandId: string } | { kind: "blocked"; devices: string[] } | { kind: "added"; enrolled: { deviceId: string; name: string; fingers: number }[]; missing: { deviceId: string; name: string; ready: boolean }[] } | { kind: "add" }`
  - `ptHeader(packages: HeaderPackage[] | null, canSell: boolean, onSale: number): { kind: "active"; running: HeaderPackage[] } | { kind: "sell" } | null`, `HeaderPackage = { name; remaining; sessionsTotal; state: PackageState; startsOn; expiresOn; trainer: { name: string } | null }`

- [ ] **Step 1: Write the failing tests** — `biometricHeader`: null access → null; `takenBy` → null; a `waiting` enrollment → adding (only with canEnroll; without it falls through); BLOCKED/BLOCKING/REMOVED/REMOVING on any device → blocked with that device's name, even when another device is enrolled; ACTIVE or UNBLOCKING with `needsEnroll: false` → added, `missing` lists devices with no enrolled user; ACTIVE with `needsEnroll: true` and nothing else → add; nothing and `canEnroll: false` → null. `ptHeader`: null → null; active or upcoming → active with those packages only; used_up/expired/cancelled only + canSell + onSale 2 → sell; canSell false → null; onSale 0 → null.
- [ ] **Step 2: Run** `npx vitest run tests/unit/member-header.test.ts` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** both functions.
- [ ] **Step 4: Run** the same — Expected: PASS.
- [ ] **Step 5: Commit** `feat(members): header state for biometric and PT buttons`.

### Task 2: One enroll watcher for the page

**Files:**
- Create: `src/app/g/[gymSlug]/members/[memberId]/enrollment-watch.tsx`
- Modify: `src/app/g/[gymSlug]/members/[memberId]/fingerprint-card.tsx`

**Interfaces:**
- Produces (client):
  - `EnrollmentWatch({ gymSlug, memberId, firstName, canPoll, children })` provider.
  - `useEnrollment(device: { deviceId: string; name: string; enrollment: Enrollment | null }): Enrollment | null` — the live view (store wins for the same or a newer command; a server command the store hasn't seen replaces it); starts watching when settling.
  - `useStartEnrollment(): (device: { deviceId: string; name: string }) => Promise<boolean>` — calls `startEnrollmentAction`, shows the existing error / blocked toasts, seeds the "sending" view, watches it.
  - `Countdown({ seconds, sending, size?: "sm" | "lg" })` moved here from the card.
  - `DoorAccessDialog({ open, onOpenChange, gymSlug, memberId, firstName, door })` exported from `fingerprint-card.tsx`; the card's Door access row uses it.

- [ ] **Step 1:** Move polling out of `DeviceRow` into the provider (same 2 s chain, same toast and `router.refresh()` on finish, stop on error as today). `DeviceRow` uses `useEnrollment` and `useStartEnrollment`.
- [ ] **Step 2:** Extract `DoorAccessDialog`; the row keeps its summary and Change button.
- [ ] **Step 3: Run** `npx tsc --noEmit -p .` and `npx eslint src/app/g/[gymSlug]/members` — Expected: clean.
- [ ] **Step 4: Commit** `refactor(biometric): one enroll watcher shared by the page`.

### Task 3: Header buttons

**Files:**
- Create: `src/app/g/[gymSlug]/members/[memberId]/header-actions.tsx`
- Modify: `src/app/g/[gymSlug]/members/[memberId]/page.tsx`, `src/app/g/[gymSlug]/pt/package-forms.tsx`, `docs/BIOMETRIC_ATTENDANCE.md`

**Interfaces:**
- Consumes: Task 1 functions; Task 2 provider, hooks, `Countdown`, `DoorAccessDialog`.
- Produces: `BiometricHeaderButton`, `PtHeaderButton`; `SellPackageDialog` gains optional `open`, `onOpenChange`, `hideTrigger`.

- [ ] **Step 1:** `SellPackageDialog`: controlled when `open` is given; `hideTrigger` drops its button.
- [ ] **Step 2:** `header-actions.tsx` per the spec tables: the biometric button (with the enroll dialog: pick → ring → added / not finished + Try again) and its menus; the PT button and its menu. Green = `border-good/40 bg-good/10 text-good-text`, red = destructive tint, icons Fingerprint / Dumbbell with a small tick badge when done.
- [ ] **Step 3:** `page.tsx`: load device access and PT data on every tab (same gates as today otherwise); wrap the page in `EnrollmentWatch`; header actions in the spec's order and phone layout; `id="fingerprint"` on the Fingerprint block and `id="pt-packages"` on the PT section with `scroll-mt`.
- [ ] **Step 4:** Docs: enrolling section of `docs/BIOMETRIC_ATTENDANCE.md` mentions the header button.
- [ ] **Step 5: Run** tsc, eslint, `npx vitest run --project unit` — Expected: clean / PASS. Screenshots of the header states at 1440 and 390.
- [ ] **Step 6: Commit** `feat(members): Add biometric and Sell PT in the member header`.

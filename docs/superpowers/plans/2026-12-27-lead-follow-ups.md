# Lead Follow-ups on the Phone (Part 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sales staff see who to call today in the GymPilot app, call or WhatsApp in one tap, and record what happened and when to call next; the web Add lead form sets the first follow-up.

**Architecture:** Pure rules (outcomes, follow-up choices, buckets, display texts) live in one shared domain module used by the server, the web and the app. The server gains a follow-ups query service and one all-or-nothing "record call outcome" service built from in-transaction steps split out of the existing lead services. The mobile API exposes them through three new contract entries plus optional fields on the dashboard and current gym; the app adds a Follow-ups tab (front desk), a hidden route plus a Dashboard card (owner, manager), and an outcome sheet that opens on return from a call.

**Tech Stack:** Next.js 16 server actions and route handlers, Prisma 7 (Postgres, RLS via `inTenant`), Zod 4, Vitest (unit + integration on the TEST DB), Expo SDK 57 + expo-router + TanStack Query, jest-expo + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-27-lead-follow-ups-design.md` (approved 2026-12-27; canvas https://claude.ai/artifact/7KfprSw7CLVyWiVw6KsNhy)

## Global Constraints

- Gym time zone for every day boundary and time; dates and times sent as local `YYYY-MM-DD` and `HH:mm` (`YYYY-MM-DDTHH:mm` together), as the web's Set follow-up does.
- Shared display texts are built without `Intl` (fixed month/weekday names, own 12-hour clock) so Node and Hermes print the same thing: times look like `11:00 AM`.
- Every write keeps the lead services' checks: `leads.manage`, plan feature `marketing`, `assertWritable`, audit, RLS (`inTenant`).
- Older installed apps must keep working: new response fields are `.optional()`; no new values are added to enums inside existing responses (the inbox `target` enum stays as it is).
- App data with names or phones uses `meta: { sensitive: true }` (memory only); the pending call is kept in memory only.
- Read-only gym: the list loads, Call dials, WhatsApp and Save are refused by the server and the app shows the server's message.
- Never run seeds; integration tests use the TEST DB; never run e2e specs.
- Commits: stage named paths only (never `package.json`, never the untracked user files); messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Next 16 page files export only default, `metadata` and route config.
- Exact copy (from the spec):
  - Outcomes: `Talked, interested` · `No answer` · `Busy, call back` · `Booked a free trial` · `Not interested`.
  - Default notes: Talked → `Ask about joining`; No answer → `Call again`; Busy → `Call back`; a New lead with no date shows `New enquiry`; web Add lead "What to do" default `Follow up`.
  - Choices: `Later today` · `Tomorrow` · `In 3 days` · `Next week` · `Pick a date`; web adds `Today` first and has no Later today.
  - Sheet titles: `How did the call go?` (from Call), `What happened?` (from Done); trial section label `Trial day`.
  - Toasts: `Saved. Next call with Arun: Sat, 11:00 AM.` · `Trial booked for Sat 2 Jan.` · `Moved to Lost.` (weekdays are the real ones for the date)
  - Done today next step: `Next: tomorrow, 11:00 AM` · `Trial: Tue 29 Dec` · `Moved to Lost`.
  - Last contact: `Called yesterday: no answer` · `WhatsApp opened today, 10:02 AM` · `Not contacted yet`.

## Review Focus

1. A lead saved "No answer, Later today" counts once in "X of Y done", shows again in the open list at its new time, and is not in Done today (test in Task 3).
2. A trial refusal during Save leaves the lead exactly as it was: same stage, follow-up, no new activity or audit row (test in Task 2).
3. Day boundaries use the gym's time zone, not the server's or the phone's: a lead due 23:30 gym time is "today" (tests in Tasks 1 and 3).
4. Read-only gym: list 200, outcome and WhatsApp refused with the read-only message, nothing written (tests in Tasks 2 and 4).
5. Front desk "Mine" shows own and unassigned leads but never a colleague's (test in Task 3).

---

### Task 1: Shared follow-up rules and the outcome request

**Files:**
- Create: `packages/shared/src/domain/follow-ups.ts`
- Modify: `packages/shared/src/validation/marketing.ts` (add `localDueAt`, `callOutcomeSchema`, `firstFollowUpSchema`; extend `leadInputSchema` only — not `leadUpdateSchema`)
- Test: `tests/unit/follow-ups.test.ts`

**Interfaces:**
- Produces (all from `@/domain/follow-ups` / `@fitcrm/shared/domain/follow-ups`):
  - `CALL_OUTCOMES = ["TALKED","NO_ANSWER","BUSY","TRIAL","NOT_INTERESTED"] as const`, `type CallOutcome`, `CALL_OUTCOME_LABELS: Record<CallOutcome,string>`, `OUTCOME_NOTES: Record<"TALKED"|"NO_ANSWER"|"BUSY",string>`, `NEW_ENQUIRY_NOTE = "New enquiry"`, `FIRST_FOLLOW_UP_NOTE = "Follow up"`, `DEFAULT_FOLLOW_UP_TIME = "11:00"`, `LATER_TODAY_CUTOFF = "21:00"`.
  - `outcomesFor(stage: LeadStage): CallOutcome[]` — TRIAL only for NEW and CONTACTED.
  - `type NextChoice = "LATER_TODAY"|"TODAY"|"TOMORROW"|"IN_3_DAYS"|"NEXT_WEEK"|"PICK"`, `NEXT_CHOICE_LABELS`, `DAY_OFFSETS = { TODAY: 0, TOMORROW: 1, IN_3_DAYS: 3, NEXT_WEEK: 7 }`.
  - `laterToday(now: Date, tz: string): { date: DateString; time: string } | null`
  - `defaultChoice(outcome: CallOutcome, laterTodayAvailable: boolean): NextChoice`
  - `defaultTime(currentDue: Date | null, tz: string): string`
  - `type FollowUpDay = "overdue"|"today"|"tomorrow"`, `type FollowUpScope = "mine"|"everyone"`, `defaultScope(role: GymRole): FollowUpScope` (FRONT_DESK → mine, else everyone).
  - `dueChip(due: Date, now: Date, tz: string): "Overdue" | "Due now" | null`
  - `clock(hhmm: string): string` ("14:05" → "2:05 PM"), `dayText(date: DateString): string` ("Sat 29 Dec"), `whenText(at: Date, now: Date, tz: string): string`
  - `lastContactText(c: { kind: "CALL"|"WHATSAPP"|"NOTE"; at: Date; outcome: CallOutcome | null } | null, now: Date, tz: string): string`
  - `nextStepText(n: { kind: "followUp"; at: Date } | { kind: "trial"; date: DateString } | { kind: "lost" } | null, now: Date, tz: string): string | null`
  - `savedText(r: { nextFollowUpAt: Date | null; trialStartDate: DateString | null; lost: boolean }, firstName: string, tz: string): string`
  - From `@/lib/validation/marketing`: `localDueAt` (the `followUpSchema.dueAt` regex, reused there), `callOutcomeSchema` (fields `outcome`, `dueAt?: string|null`, `trialDate?: string|null`, `note: string|null`, `fromCall: boolean` default false; refine: `dueAt` required for TALKED/NO_ANSWER/BUSY with message "Choose when to call next" on path `dueAt`; `trialDate` required and a valid date for TRIAL, message "Choose the trial day" on path `trialDate`), `type CallOutcomeInput`, `firstFollowUpSchema = z.object({ dueAt: localDueAt, note: z.string().trim().max(200) → "" becomes FIRST_FOLLOW_UP_NOTE })`, and `leadInputSchema` gains `followUp: firstFollowUpSchema.nullable().optional()` → output `followUp: {dueAt, note} | null`.

- [ ] **Step 1: Write the failing tests** in `tests/unit/follow-ups.test.ts` (TZ = "Asia/Kolkata"; build instants with `localDateTime`):

```ts
it("offers a trial only to leads not in a trial yet", () => {
  expect(outcomesFor("NEW")).toEqual(["TALKED", "NO_ANSWER", "BUSY", "TRIAL", "NOT_INTERESTED"]);
  expect(outcomesFor("CONTACTED")).toContain("TRIAL");
  expect(outcomesFor("TRIAL_BOOKED")).toEqual(["TALKED", "NO_ANSWER", "BUSY", "NOT_INTERESTED"]);
  expect(outcomesFor("TRIAL_VISITED")).not.toContain("TRIAL");
});
it("later today is two hours on, rounded up to the half hour, and gone after 21:00", () => {
  expect(laterToday(at("2026-12-27", "10:10"), TZ)).toEqual({ date: "2026-12-27", time: "12:30" });
  expect(laterToday(at("2026-12-27", "10:30"), TZ)).toEqual({ date: "2026-12-27", time: "12:30" });
  expect(laterToday(at("2026-12-27", "19:00"), TZ)).toEqual({ date: "2026-12-27", time: "21:00" });
  expect(laterToday(at("2026-12-27", "19:01"), TZ)).toBeNull();
  expect(laterToday(at("2026-12-27", "23:00"), TZ)).toBeNull();
});
it("picks the default next step by outcome", () => {
  expect(defaultChoice("TALKED", true)).toBe("IN_3_DAYS");
  expect(defaultChoice("NO_ANSWER", true)).toBe("TOMORROW");
  expect(defaultChoice("BUSY", true)).toBe("LATER_TODAY");
  expect(defaultChoice("BUSY", false)).toBe("TOMORROW");
  expect(defaultChoice("TRIAL", true)).toBe("TOMORROW");
});
it("keeps the lead's time of day, else 11:00", () => {
  expect(defaultTime(at("2026-12-20", "16:30"), TZ)).toBe("16:30");
  expect(defaultTime(null, TZ)).toBe("11:00");
});
it("marks overdue before today and due now from today's due time, in the gym's zone", () => {
  const now = at("2026-12-27", "11:00");
  expect(dueChip(at("2026-12-26", "23:30"), now, TZ)).toBe("Overdue");
  expect(dueChip(at("2026-12-27", "10:00"), now, TZ)).toBe("Due now");
  expect(dueChip(at("2026-12-27", "23:30"), now, TZ)).toBeNull();
});
it("writes times and days without Intl", () => {
  expect(clock("00:05")).toBe("12:05 AM");
  expect(clock("14:00")).toBe("2:00 PM");
  expect(dayText("2026-12-29")).toBe("Tue 29 Dec");
  const now = at("2026-12-27", "09:00");
  expect(whenText(at("2026-12-27", "11:00"), now, TZ)).toBe("today, 11:00 AM");
  expect(whenText(at("2026-12-28", "11:00"), now, TZ)).toBe("tomorrow, 11:00 AM");
  expect(whenText(at("2027-01-03", "18:30"), now, TZ)).toBe("Sun 3 Jan, 6:30 PM");
});
it("says how the lead was last contacted", () => {
  const now = at("2026-12-27", "12:00");
  expect(lastContactText(null, now, TZ)).toBe("Not contacted yet");
  expect(lastContactText({ kind: "CALL", at: at("2026-12-26", "17:00"), outcome: "NO_ANSWER" }, now, TZ)).toBe("Called yesterday: no answer");
  expect(lastContactText({ kind: "WHATSAPP", at: at("2026-12-27", "10:02"), outcome: null }, now, TZ)).toBe("WhatsApp opened today, 10:02 AM");
  expect(lastContactText({ kind: "NOTE", at: at("2026-12-20", "10:00"), outcome: "BUSY" }, now, TZ)).toBe("Noted on 20 Dec: busy, call back");
});
it("says the next step and the toast", () => {
  const now = at("2026-12-27", "12:00");
  expect(nextStepText({ kind: "followUp", at: at("2026-12-28", "11:00") }, now, TZ)).toBe("Next: tomorrow, 11:00 AM");
  expect(nextStepText({ kind: "trial", date: "2026-12-29" }, now, TZ)).toBe("Trial: Tue 29 Dec");
  expect(nextStepText({ kind: "lost" }, now, TZ)).toBe("Moved to Lost");
  expect(savedText({ nextFollowUpAt: at("2027-01-02", "11:00"), trialStartDate: null, lost: false }, "Arun", TZ)).toBe("Saved. Next call with Arun: Sat, 11:00 AM.");
  expect(savedText({ nextFollowUpAt: null, trialStartDate: "2027-01-02", lost: false }, "Arun", TZ)).toBe("Trial booked for Sat 2 Jan.");
  expect(savedText({ nextFollowUpAt: null, trialStartDate: null, lost: true }, "Arun", TZ)).toBe("Moved to Lost.");
});
it("validates an outcome", () => {
  expect(callOutcomeSchema.safeParse({ outcome: "NO_ANSWER", note: "" }).success).toBe(false);
  expect(callOutcomeSchema.parse({ outcome: "NO_ANSWER", dueAt: "2026-12-28T11:00", note: "" })).toMatchObject({ note: null, fromCall: false });
  expect(callOutcomeSchema.safeParse({ outcome: "TRIAL", note: "" }).success).toBe(false);
  expect(callOutcomeSchema.safeParse({ outcome: "TRIAL", trialDate: "2026-12-29" }).success).toBe(true);
  expect(callOutcomeSchema.safeParse({ outcome: "NOT_INTERESTED" }).success).toBe(true);
});
it("adds an optional first follow-up to a new lead only", () => {
  const base = { firstName: "A", phone: "98765 43210", source: "WALK_IN" };
  expect(leadInputSchema.parse(base).followUp).toBeNull();
  expect(leadInputSchema.parse({ ...base, followUp: { dueAt: "2026-12-28T11:00", note: "" } }).followUp).toEqual({ dueAt: "2026-12-28T11:00", note: "Follow up" });
  expect("followUp" in leadUpdateSchema.parse({ ...base, leadId: "l1" })).toBe(false);
});
```
`at(date, hhmm)` is a local helper: `localDateTime(date, hhmm, TZ)`. Note: in `whenText` and `dayText`, the weekday comes from the date itself (2027-01-03 is a Sunday, 2026-12-29 a Tuesday) — the spec's "Sat 29 Dec" was illustrative.

- [ ] **Step 2: Run them and watch them fail**

Run (PowerShell): `Set-Location C:\superkalai\crm-admin-portal; npx vitest run --project unit tests/unit/follow-ups.test.ts`
Expected: FAIL — cannot resolve `@/domain/follow-ups`.

- [ ] **Step 3: Implement `packages/shared/src/domain/follow-ups.ts` and the schemas**

`laterToday`: local time of `now + 2h`, rounded up to the next :00 or :30 (unchanged when already on one); null when its local date isn't today or it is after `21:00`. Day words in `whenText`/`lastContactText`: same local date → "today", one day before → "yesterday" (one day after → "tomorrow" in `whenText`), otherwise `dayText` (`whenText`) or `on D Mon` (`lastContactText`). Outcome text in `lastContactText` is the label lower-cased. `savedText` time part is `${weekdayShort}, ${clock}`.

- [ ] **Step 4: Run the tests again**

Run: same command. Expected: PASS (all tests in the file).

- [ ] **Step 5: Commit**

```bash
git add packages/shared/src/domain/follow-ups.ts packages/shared/src/validation/marketing.ts tests/unit/follow-ups.test.ts
git commit -m "feat(marketing): shared rules for lead follow-ups"
```

---

### Task 2: Record a call outcome in one transaction; first follow-up on a new lead

**Files:**
- Modify: `src/server/services/marketing/leads.ts` (split `markLostInTx`, `setFollowUpInTx` out of `markLost` / `setFollowUp`; `createLead` sets `input.followUp`)
- Modify: `src/server/services/marketing/trial.ts` (split `bookTrialInTx` out of `bookTrial`)
- Create: `src/server/services/marketing/follow-ups.ts` (`recordCallOutcome`; Task 3 adds the queries here)
- Modify: `src/server/services/marketing/shared.ts` (add `assertDueAhead`)
- Test: `tests/integration/marketing-follow-ups.test.ts` (new; copy `marketing-trial.test.ts`'s `beforeAll`: two gyms, TZ Asia/Kolkata, active TEST subscriptions for both gyms, Alice's monthly membership and phone `+91 91111 11111` as `ALICE_PHONE`, `owner`, `desk` and `ownerB` contexts)

**Interfaces:**
- Consumes: Task 1 `CALL_OUTCOME_LABELS`, `OUTCOME_NOTES`, `outcomesFor`, `CallOutcomeInput`, `leadInputSchema.followUp`.
- Produces:
  - `markLostInTx(tx: Tx, ctx: TenantContext, lead: { id: string; stage: LeadStage }, input: { reason: LostReason; note: string | null }, meta: RequestMeta): Promise<void>` — same writes as today's `markLost` (update, LOST activity, `lead.lost` audit).
  - `setFollowUpInTx(tx: Tx, ctx: TenantContext, leadId: string, dueAt: Date, note: string, meta: RequestMeta): Promise<void>` — update + FOLLOW_UP_SET activity + `lead.follow_up` audit.
  - `bookTrialInTx(tx: Tx, ctx: TenantContext, input: { leadId; startDate; memberId?; managerOverride }, meta: RequestMeta)` — everything inside today's `inTenant` callback, including the advisory lock; same return.
  - `recordCallOutcome(ctx: TenantContext, input: { leadId: string } & CallOutcomeInput, meta: RequestMeta): Promise<{ outcome: CallOutcome; nextFollowUpAt: Date | null; trialStartDate: DateString | null; lost: boolean }>`
  - `assertDueAhead(dueAt: Date): void` (exported from `src/server/services/marketing/shared.ts`, so `leads.ts` and `follow-ups.ts` don't import each other) — ValidationError "Choose a time that hasn't passed." on field `dueAt` when `dueAt < now − 5 minutes`.

- [ ] **Step 1: Write the failing integration tests** (describe "recording a call outcome" and "first follow-up"):

```ts
it("no answer: sets the next call, keeps the stage, logs a call with the outcome", async () => {
  const { leadId } = await lead(desk, "90000 00001");
  const r = await recordCallOutcome(desk, { leadId, outcome: "NO_ANSWER", dueAt: `${tomorrow()}T11:00`, trialDate: null, note: null, fromCall: true }, meta);
  expect(r).toMatchObject({ outcome: "NO_ANSWER", lost: false, trialStartDate: null });
  const l = await db().lead.findUniqueOrThrow({ where: { id: leadId } });
  expect(l).toMatchObject({ stage: "NEW", nextFollowUpNote: "Call again", followUpNotifiedAt: null });
  expect(l.nextFollowUpAt).toEqual(localDateTime(tomorrow(), "11:00", TZ));
  const acts = await db().leadActivity.findMany({ where: { leadId }, orderBy: { at: "asc" } });
  expect(acts.find((a) => a.kind === "CALL")).toMatchObject({ body: "No answer", data: { outcome: "NO_ANSWER" }, staffId: w.staff.deskA.id });
  expect(acts.some((a) => a.kind === "FOLLOW_UP_SET")).toBe(true);
  expect(await db().auditLog.count({ where: { action: "lead.call_outcome", entityId: leadId } })).toBe(1);
});
it("talked: a New lead moves to Contacted; Done logs a NOTE with the staff note", async () => {
  const { leadId } = await lead(desk, "90000 00002");
  await recordCallOutcome(desk, { leadId, outcome: "TALKED", dueAt: `${addDays(today(), 3)}T11:00`, trialDate: null, note: "Wants mornings", fromCall: false }, meta);
  const l = await db().lead.findUniqueOrThrow({ where: { id: leadId } });
  expect(l).toMatchObject({ stage: "CONTACTED", nextFollowUpNote: "Wants mornings" });
  expect(await db().leadActivity.findFirst({ where: { leadId, kind: "NOTE" } })).toMatchObject({ body: "Talked, interested: Wants mornings", data: { outcome: "TALKED" } });
  expect(await db().leadActivity.count({ where: { leadId, kind: "STAGE_CHANGED" } })).toBe(1);
});
it("not interested: Lost with reason Not interested any more, no follow-up", async () => {
  const { leadId } = await lead(desk, "90000 00003");
  const r = await recordCallOutcome(desk, { leadId, outcome: "NOT_INTERESTED", dueAt: null, trialDate: null, note: "Too far", fromCall: true }, meta);
  expect(r.lost).toBe(true);
  expect(await db().lead.findUniqueOrThrow({ where: { id: leadId } })).toMatchObject({ stage: "LOST", lostReason: "NOT_INTERESTED", lostNote: "Too far", nextFollowUpAt: null });
});
it("booked a trial: books it for that day and returns the date", async () => {
  const { leadId } = await lead(desk, "90000 00004");
  const r = await recordCallOutcome(desk, { leadId, outcome: "TRIAL", dueAt: null, trialDate: tomorrow(), note: null, fromCall: true }, meta);
  expect(r).toMatchObject({ trialStartDate: tomorrow(), lost: false });
  expect((await db().lead.findUniqueOrThrow({ where: { id: leadId } })).stage).toBe("TRIAL_BOOKED");
  expect(await db().leadActivity.findFirst({ where: { leadId, kind: "CALL" } })).toMatchObject({ data: { outcome: "TRIAL" } });
});
it("a refused trial changes nothing", async () => {
  // Alice (memberA) is a paying member with this phone: bookTrial refuses "Already a member".
  const { leadId } = await lead(desk, ALICE_PHONE);
  const before = await snapshot(leadId); // lead row, activity count, audit count
  await expect(recordCallOutcome(desk, { leadId, outcome: "TRIAL", dueAt: null, trialDate: tomorrow(), note: null, fromCall: true }, meta)).rejects.toThrow("Already a member");
  expect(await snapshot(leadId)).toEqual(before);
});
it("refuses a trial for a lead already in one, a past time, a closed lead, and a read-only gym", async () => {
  const { leadId } = await lead(desk, "90000 00005");
  await recordCallOutcome(desk, { leadId, outcome: "TRIAL", dueAt: null, trialDate: today(), note: null, fromCall: true }, meta);
  await expect(recordCallOutcome(desk, { leadId, outcome: "TRIAL", dueAt: null, trialDate: tomorrow(), note: null, fromCall: true }, meta)).rejects.toThrow(ValidationError);
  const other = (await lead(desk, "90000 00006")).leadId;
  await expect(recordCallOutcome(desk, { leadId: other, outcome: "BUSY", dueAt: `${addDays(today(), -1)}T11:00`, trialDate: null, note: null, fromCall: true }, meta)).rejects.toThrow("Choose a time that hasn't passed.");
  const readOnly = { ...desk, access: { ...desk.access, writable: false } };
  await expect(recordCallOutcome(readOnly, { leadId: other, outcome: "BUSY", dueAt: `${tomorrow()}T11:00`, trialDate: null, note: null, fromCall: true }, meta)).rejects.toThrow();
  expect(await db().leadActivity.count({ where: { leadId: other, kind: { in: ["CALL", "NOTE"] } } })).toBe(0);
});
it("first follow-up: a new lead gets it; an existing open lead gets it too", async () => {
  const input = (phone: string) => leadInputSchema.parse({ firstName: "F", phone, source: "WALK_IN", followUp: { dueAt: `${tomorrow()}T11:00`, note: "" } });
  const { leadId } = await createLead(desk, input("90000 00007"), meta);
  expect(await db().lead.findUniqueOrThrow({ where: { id: leadId } })).toMatchObject({ nextFollowUpNote: "Follow up", nextFollowUpAt: localDateTime(tomorrow(), "11:00", TZ) });
  const again = await createLead(desk, leadInputSchema.parse({ firstName: "F", phone: "90000 00007", source: "WALK_IN", followUp: { dueAt: `${addDays(today(), 3)}T10:00`, note: "Send prices" } }), meta);
  expect(again).toEqual({ leadId, existing: true });
  expect((await db().lead.findUniqueOrThrow({ where: { id: leadId } })).nextFollowUpNote).toBe("Send prices");
});
```

- [ ] **Step 2: Run and watch them fail**

Run: `Set-Location C:\superkalai\crm-admin-portal; npx vitest run --project integration tests/integration/marketing-follow-ups.test.ts`
Expected: FAIL — `recordCallOutcome` not exported / module not found.

- [ ] **Step 3: Split the in-transaction helpers** (`markLostInTx`, `setFollowUpInTx`, `bookTrialInTx`) so `markLost`, `setFollowUp` and `bookTrial` become guard + `inTenant(ctx, tx => helper(...))` with unchanged behaviour. `createLead`: when `input.followUp`, `assertDueAhead` then `setFollowUpInTx` on the new lead, or on the existing open lead in the "Enquired again" path.

- [ ] **Step 4: Implement `recordCallOutcome`** in `follow-ups.ts`: guard (`assertCan leads.manage`, `assertMarketing`, `assertWritable`); one `inTenant`; `pg_advisory_xact_lock(hashtext('lead:'+id))` (the same key `bookTrialInTx` takes; Postgres advisory locks are re-entrant in a session); `findLead`; open stage required ("Follow-ups are for open leads."); outcome must be in `outcomesFor(stage)` ("Book this trial on the web." otherwise); then NOT_INTERESTED → `markLostInTx(reason "NOT_INTERESTED")`; TRIAL → `bookTrialInTx({ startDate: trialDate, managerOverride: false })`; else `assertDueAhead`, NEW + (TALKED|BUSY) → stage CONTACTED + STAGE_CHANGED activity "New → Contacted", `setFollowUpInTx(note ?? OUTCOME_NOTES[outcome])`. Then the outcome activity (CALL if `fromCall` else NOTE; body label or `label: note`; `data: { outcome }`) and audit `lead.call_outcome` with `{ outcome, from: stage, to: newStage }`. Return `nextFollowUpAt` (set or null), `trialStartDate`, `lost`.

- [ ] **Step 5: Run the integration file, then the existing marketing integration tests**

Run: `npx vitest run --project integration tests/integration/marketing-follow-ups.test.ts tests/integration/marketing-leads.test.ts tests/integration/marketing-trial.test.ts tests/integration/marketing-review-fixes.test.ts`
Expected: PASS, all files.

- [ ] **Step 6: Commit**

```bash
git add src/server/services/marketing/leads.ts src/server/services/marketing/trial.ts src/server/services/marketing/shared.ts src/server/services/marketing/follow-ups.ts tests/integration/marketing-follow-ups.test.ts
git commit -m "feat(marketing): save a call outcome in one step; first follow-up on new leads"
```

---

### Task 3: The follow-ups list and the dashboard summary

**Files:**
- Modify: `src/server/services/marketing/follow-ups.ts` (add `followUpList`, `followUpSummary`)
- Test: `tests/integration/marketing-follow-ups.test.ts` (describe "the follow-ups list")

**Interfaces:**
- Consumes: Task 1 `defaultScope`, `NEW_ENQUIRY_NOTE`, `FollowUpDay`, `FollowUpScope`, `CallOutcome`; `dayBounds`, `todayFor`, `leadCrypto`, `fullName`, `LEAD_SOURCE_LABELS`.
- Produces (plain JSON-ready objects; dates as ISO strings):
  - `followUpList(ctx: TenantContext, q: { scope?: FollowUpScope; day?: FollowUpDay }): Promise<FollowUpList>` where `FollowUpList = { scope; day; today: DateString; counts: { overdue; today; tomorrow }; progress: { done; total }; leads: FollowUpLead[]; doneToday: DoneLead[] }`,
    `FollowUpLead = { id; name; firstName; phone; stage; source /* label */; dueAt: string; dated: boolean; note: string; unassigned: boolean; lastContact: { kind: "CALL"|"WHATSAPP"|"NOTE"; at: string; outcome: CallOutcome|null } | null }`,
    `DoneLead = { id; name; outcome: CallOutcome; at: string; next: { kind: "followUp"; at: string } | { kind: "trial"; date: DateString } | { kind: "lost" } | null }`.
  - `followUpSummary(ctx: TenantContext): Promise<{ scope; toCall; overdue; done; total; next: { id; name; phone; dueAt: string } | null } | null>` — null without `leads.manage` or the marketing feature.
  - `followUpsAvailable(ctx: TenantContext): boolean` (permission `leads.manage` + marketing feature).

Rules (from the spec, decided): due = `nextFollowUpAt`, or `createdAt` for a NEW lead with no date; only open stages; scope mine = `assignedToStaffId = me OR null`; `day` absent → today, or overdue when today is 0 and overdue > 0; counts are full counts, `leads` at most 200, sorted by due; outcome activity = kind CALL/NOTE with `data.outcome`, today in gym zone; `done` = distinct in-scope leads with an outcome today; `total` = done + open in-scope leads due by end of today with no outcome today; `doneToday` (only when day = today) = leads with an outcome today not due again by end of today, outcome = latest today, `next` from the lead now (LOST → lost; TRIAL_BOOKED → trial membership start date; else nextFollowUpAt); `lastContact` = latest CALL, WHATSAPP, or NOTE with an outcome; `summary.toCall` = counts.overdue + counts.today, `next` = first lead due by end of today, scope = `defaultScope(ctx.role)`.

- [ ] **Step 1: Write the failing tests** (fresh leads created through `createLead`, then dates set directly with the owner DB; `now`-relative instants in TZ):

```ts
it("buckets by the gym's day, lists New leads without a date from when they came in, hides other undated leads", async () => {
  // seeded: overdueLead (yesterday 10:00), todayLead (today 23:30), tomorrowLead (tomorrow 11:00),
  // newNoDate (NEW, no date, created now), contactedNoDate (CONTACTED, no date), lostLead (LOST, due today)
  const r = await followUpList(owner, { scope: "everyone", day: "today" });
  expect(r.counts).toEqual({ overdue: 1, today: 2, tomorrow: 1 });
  expect(r.leads.map((l) => l.id)).toEqual([newNoDate, todayLead]);
  expect(r.leads[0]).toMatchObject({ note: "New enquiry", dated: false, stage: "NEW" });
  expect(r.leads[1]).toMatchObject({ dated: true, phone: expect.stringContaining("9") });
});
it("Mine shows my leads and unassigned ones, never a colleague's", async () => {
  // deskLead (assigned desk), ownerLead (assigned owner), unassignedLead — all due today
  const ids = (await followUpList(desk, { scope: "mine", day: "today" })).leads.map((l) => l.id);
  expect(ids).toEqual(expect.arrayContaining([deskLead, unassignedLead]));
  expect(ids).not.toContain(ownerLead);
  expect((await followUpList(desk, { scope: "mine", day: "today" })).leads.find((l) => l.id === unassignedLead)?.unassigned).toBe(true);
});
it("defaults: front desk Mine, owner Everyone; Overdue when today is empty", async () => {
  expect((await followUpList(desk, {})).scope).toBe("mine");
  expect((await followUpList(owner, {})).scope).toBe("everyone");
  // in a fresh gym B world with one overdue lead only:
  expect((await followUpList(ownerB, {})).day).toBe("overdue");
});
it("counts a lead once when it is due again later today, and keeps it out of Done today", async () => {
  // a and b: the desk's leads, both due today with no outcome yet
  const before = (await followUpList(desk, { scope: "mine", day: "today" })).progress;
  await recordCallOutcome(desk, { leadId: a, outcome: "NO_ANSWER", dueAt: laterTodayLocal(), trialDate: null, note: null, fromCall: true }, meta);
  await recordCallOutcome(desk, { leadId: b, outcome: "TALKED", dueAt: `${addDays(today(), 3)}T11:00`, trialDate: null, note: null, fromCall: true }, meta);
  const r = await followUpList(desk, { scope: "mine", day: "today" });
  expect(r.progress).toEqual({ done: before.done + 2, total: before.total });
  expect(r.leads.map((l) => l.id)).toContain(a);
  expect(r.doneToday.map((d) => d.id)).toEqual([b]);
  expect(r.doneToday[0]).toMatchObject({ outcome: "TALKED", next: { kind: "followUp" } });
  expect(r.leads.find((l) => l.id === a)?.lastContact).toMatchObject({ kind: "CALL", outcome: "NO_ANSWER" });
});
it("lists a lead moved to Lost today under Done today", async () => {
  await recordCallOutcome(desk, { leadId: c, outcome: "NOT_INTERESTED", dueAt: null, trialDate: null, note: null, fromCall: true }, meta);
  expect((await followUpList(desk, { scope: "mine", day: "today" })).doneToday.find((d) => d.id === c)?.next).toEqual({ kind: "lost" });
});
it("summary follows the role's scope and is null without Marketing", async () => {
  const s = await followUpSummary(desk);
  expect(s).toMatchObject({ scope: "mine" });
  expect(s!.toCall).toBe(s!.overdue + (await followUpList(desk, { scope: "mine", day: "today" })).counts.today);
  await db().platformPlan.update({ where: { code: "TEST" }, data: { featureMarketing: false } });
  try { expect(await followUpSummary(await fresh(desk))).toBeNull(); }
  finally { await db().platformPlan.update({ where: { code: "TEST" }, data: { featureMarketing: true } }); }
});
it("a read-only gym can still see the list", async () => {
  const readOnly = { ...desk, access: { ...desk.access, writable: false } };
  await expect(followUpList(readOnly, {})).resolves.toMatchObject({ scope: "mine" });
});
```
(`fresh(ctx)` re-resolves the tenant after the plan change; `laterTodayLocal()` is today at the next whole hour + 1h, skipped with `it.skipIf` after 22:00 IST so the test is not flaky near midnight.)

- [ ] **Step 2: Run and watch them fail**

Run: `npx vitest run --project integration tests/integration/marketing-follow-ups.test.ts`
Expected: FAIL — `followUpList` is not a function.

- [ ] **Step 3: Implement `followUpList`, `followUpSummary`, `followUpsAvailable`.** Guard for reads: `assertCan(ctx, "leads.manage")` + `assertMarketing` (no `assertWritable`). One `inTenant`. Due filter helper: `OR: [{ nextFollowUpAt: range }, { stage: "NEW", nextFollowUpAt: null, createdAt: range }]`. Fetch the page with `orderBy: [{ nextFollowUpAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }], take: 200`, then sort by due in JS. Outcome activities: `leadActivity.findMany({ where: { kind: { in: ["CALL","NOTE"] }, at: { gte: todayStart }, lead: scopeWhere }, select: { leadId, data, at } })`, keep rows whose `data.outcome` is a `CallOutcome`.

- [ ] **Step 4: Run the file again**

Run: same. Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/server/services/marketing/follow-ups.ts tests/integration/marketing-follow-ups.test.ts
git commit -m "feat(marketing): follow-ups list and today's summary"
```

---

### Task 4: Mobile API: contract, routes, dashboard field, current-gym flag

**Files:**
- Modify: `packages/shared/src/api/schemas.ts` (add `followUpsQuerySchema`, `staffFollowUpsResponseSchema`, `leadIdParamsSchema`, `callOutcomeResponseSchema`, `leadWhatsappResponseSchema`, `followUpSummarySchema`; `staffDashboardResponseSchema.followUps: followUpSummarySchema.nullable().optional()`; `currentGymSchema.followUps: z.boolean().optional()`)
- Modify: `packages/shared/src/api/contract.ts` (entries `staffFollowUps`, `staffLeadOutcome`, `staffLeadWhatsapp`)
- Create: `src/app/api/mobile/v1/staff/follow-ups/route.ts`, `src/app/api/mobile/v1/staff/leads/[leadId]/outcome/route.ts`, `src/app/api/mobile/v1/staff/leads/[leadId]/whatsapp/route.ts`
- Modify: `src/server/services/staff-app.ts` (`staffDashboard` adds `followUps: await followUpSummary(ctx)`; adapters serialise Dates to ISO)
- Modify: `src/server/mobile/auth.ts` (`currentGymOf`: `followUps: isMember ? false : followUpsAvailable(ctx as TenantContext)`)
- Modify: `tests/integration/mobile-api-matrix.test.ts` (`A.leadId` created in gym A; `sampleBody` for `staffLeadOutcome` = `{ outcome: "NO_ANSWER", dueAt: \`${addDays(today(), 1)}T11:00\`, note: "" }`; lead's first name added to `secrets`)
- Test: `tests/integration/mobile-follow-ups.test.ts` (new; token flow as in `mobile-shop.test.ts`)

**Interfaces:**
- Consumes: Task 2 `recordCallOutcome`; Task 3 `followUpList`, `followUpSummary`, `followUpsAvailable`; existing `logActivity`.
- Produces (contract names the app calls):
  - `staffFollowUps`: `GET /staff/follow-ups`, query `{ scope?: "mine"|"everyone"; day?: "overdue"|"today"|"tomorrow" }`, response = Task 3 `FollowUpList` (stage `z.enum(LEAD_STAGES)`, outcome `z.enum(CALL_OUTCOMES)`, `next` a discriminated union on `kind`, nullable).
  - `staffLeadOutcome`: `POST /staff/leads/{leadId}/outcome`, body `callOutcomeSchema`, response `{ outcome; nextFollowUpAt: string|null; trialStartDate: string|null; lost: boolean }`.
  - `staffLeadWhatsapp`: `POST /staff/leads/{leadId}/whatsapp`, no body, response `{ waUrl: string | null }` (route calls `logActivity(auth.staff, { leadId, kind: "WHATSAPP", body: "" }, meta)`).
  - `ResponseOf<"staffDashboard">["followUps"]`: `{ scope; toCall; overdue; done; total; next: { id; name; phone; dueAt } | null } | null | undefined`.
  - `CurrentGym.followUps?: boolean`.

- [ ] **Step 1: Write the failing tests** in `tests/integration/mobile-follow-ups.test.ts`:

```ts
it("the front desk lists follow-ups, saves an outcome and opens WhatsApp", async () => {
  const list = await callApi<FollowUps>(followUpsRoute.GET, { token: tokens.desk });
  expect(list.status).toBe(200);
  expect(list.body).toMatchObject({ scope: "mine", counts: expect.any(Object) });
  const saved = await callApi(outcomeRoute.POST, { token: tokens.desk, params: { leadId }, body: { outcome: "BUSY", dueAt: `${tomorrow()}T11:00`, note: "", fromCall: true } });
  expect(saved.status).toBe(200);
  expect(saved.body).toMatchObject({ outcome: "BUSY", lost: false, nextFollowUpAt: localDateTime(tomorrow(), "11:00", TZ).toISOString() });
  const wa = await callApi<{ waUrl: string }>(whatsappRoute.POST, { token: tokens.desk, params: { leadId } });
  expect(wa.body.waUrl).toMatch(/^https:\/\/wa\.me\/91/);
});
it("a trainer and a gym without Marketing are refused; the flag and dashboard follow", async () => {
  expect((await callApi(followUpsRoute.GET, { token: tokens.trainer })).status).toBe(403);
  expect((await callApi<{ followUps?: boolean }>(gymRoute.GET, { token: tokens.desk })).body.followUps).toBe(true);
  expect((await callApi<{ followUps?: boolean }>(gymRoute.GET, { token: tokens.trainer })).body.followUps).toBe(false);
  expect((await callApi<{ followUps: unknown }>(dashboardRoute.GET, { token: tokens.desk })).body.followUps).toMatchObject({ scope: "mine" });
  // plan without marketing: flag false, dashboard followUps null, list 403
});
it("a read-only gym lists but refuses saving and WhatsApp with the read-only message", async () => {
  // expire gym A's subscription for this test, restore after
  expect((await callApi(followUpsRoute.GET, { token: tokens.desk })).status).toBe(200);
  const r = await callApi<{ error: { message: string } }>(outcomeRoute.POST, { token: tokens.desk, params: { leadId }, body: { outcome: "BUSY", dueAt: `${tomorrow()}T11:00`, note: "" } });
  expect([r.status, r.body.error.code]).toEqual([409, "read_only"]);
  expect((await callApi(whatsappRoute.POST, { token: tokens.desk, params: { leadId } })).status).toBe(409);
});
it("an older app's schemas still parse the new responses", () => {
  // old schemas = the current ones with the new optional keys removed: z.object strips unknown keys
  expect(staffDashboardResponseSchema.omit({ followUps: true }).safeParse(dashboardBody).success).toBe(true);
  expect(currentGymSchema.omit({ followUps: true }).safeParse(gymBody).success).toBe(true);
});
```
(Trainer: add a trainer user and staff member to gym A in `beforeAll`, as `mobile-fitness.test.ts` does. Read-only: `gymSubscription.updateMany({ where: { gymId: w.gymA.id }, data: { status: "EXPIRED" } })`, take a fresh token, restore `ACTIVE` in `finally` — the pattern in `mobile-fitness.test.ts` "read-only gyms". `assertWritable` throws `GymReadOnlyError`: 409, code `read_only`.)

- [ ] **Step 2: Run and watch them fail**

Run: `npx vitest run --project integration tests/integration/mobile-follow-ups.test.ts`
Expected: FAIL — route modules not found.

- [ ] **Step 3: Add the schemas, contract entries, three routes, the dashboard field and the current-gym flag** (as in Interfaces; `tag: "Staff"`; summaries: "Leads to call: counts, progress, the day's leads and done today", "Save what happened on a call and when to call next", "Log a WhatsApp chat with a lead and get its link").

- [ ] **Step 4: Update the API matrix** (`A.leadId`, `sampleBody`, secrets) and run both files plus the staff tests

Run: `npx vitest run --project integration tests/integration/mobile-follow-ups.test.ts tests/integration/mobile-api-matrix.test.ts tests/integration/mobile-staff.test.ts tests/integration/mobile-auth.test.ts`
Expected: PASS, all files.

- [ ] **Step 5: Typecheck and lint**

Run (Bash): `cd /c/superkalai/crm-admin-portal && npx tsc --noEmit && npx eslint packages/shared/src src/server src/app/api tests/integration/mobile-follow-ups.test.ts`
Expected: no errors.

- [ ] **Step 6: Commit**

```bash
git add packages/shared/src/api/schemas.ts packages/shared/src/api/contract.ts src/app/api/mobile/v1/staff/follow-ups src/app/api/mobile/v1/staff/leads src/server/services/staff-app.ts src/server/mobile/auth.ts tests/integration/mobile-api-matrix.test.ts tests/integration/mobile-follow-ups.test.ts
git commit -m "feat(mobile-api): follow-ups list, call outcome and WhatsApp endpoints"
```

---

### Task 5: Web Add lead: "Next follow-up"

**Files:**
- Create: `src/app/g/[gymSlug]/marketing/first-follow-up.tsx` (client component `FirstFollowUpFields`)
- Modify: `src/app/g/[gymSlug]/marketing/lead-forms.tsx` (`LeadDialog` gains prop `timezone: string`; renders `FirstFollowUpFields` when not editing; default value `followUp` = Tomorrow 11:00, note "")
- Modify: `src/app/g/[gymSlug]/marketing/add-enquiry.tsx` (prop `timezone`), `src/app/g/[gymSlug]/layout.tsx` (passes `ctx.gym.timezone`), `src/app/g/[gymSlug]/marketing/page.tsx` (passes `ctx.gym.timezone` to the Add lead dialog)
- Test: `tests/unit/follow-ups.test.ts` (add one test)

**Interfaces:**
- Consumes: Task 1 `DAY_OFFSETS`, `NEXT_CHOICE_LABELS`, `DEFAULT_FOLLOW_UP_TIME`, `FIRST_FOLLOW_UP_NOTE`; `addDays`, `localDate`.
- Produces: `firstFollowUpDueAt(choice: "TODAY"|"TOMORROW"|"IN_3_DAYS"|"NEXT_WEEK"|"PICK", today: DateString, picked: DateString | null, time: string): string | null` in `packages/shared/src/domain/follow-ups.ts` (null when PICK has no date).

- [ ] **Step 1: Write the failing unit test**

```ts
it("builds the web's first follow-up", () => {
  expect(firstFollowUpDueAt("TOMORROW", "2026-12-27", null, "11:00")).toBe("2026-12-28T11:00");
  expect(firstFollowUpDueAt("NEXT_WEEK", "2026-12-27", null, "09:30")).toBe("2027-01-03T09:30");
  expect(firstFollowUpDueAt("PICK", "2026-12-27", "2027-01-15", "11:00")).toBe("2027-01-15T11:00");
  expect(firstFollowUpDueAt("PICK", "2026-12-27", null, "11:00")).toBeNull();
});
```

- [ ] **Step 2: Run it and watch it fail** — `npx vitest run --project unit tests/unit/follow-ups.test.ts` → FAIL (`firstFollowUpDueAt` not exported).

- [ ] **Step 3: Implement `firstFollowUpDueAt`, then the form section.** Section heading "Next follow-up"; chips Today · Tomorrow · In 3 days · Next week · Pick a date (radio group, `aria-pressed` buttons like the rest of the form's chips; Tomorrow selected); a date input shown only for Pick a date; time input default 11:00; "What to do" input with placeholder "Follow up". The section writes `followUp` into the form with `form.setValue`; a server field error on `followUp.dueAt` or `dueAt` shows under the section. Hidden when editing.

- [ ] **Step 4: Run the unit test, typecheck and lint**

Run: `npx vitest run --project unit tests/unit/follow-ups.test.ts`; Bash: `npx tsc --noEmit && npx eslint "src/app/g/[gymSlug]"` → PASS / no errors.

- [ ] **Step 5: Look at it** — Playwright at 1440 px on the user's dev server (`localhost:3000`), owner of iron-temple, open Add enquiry: the section shows with Tomorrow selected and 11:00; Pick a date shows a date field; Cancel. Never submit (the dev gym is read-only; if the button is hidden, use the same temporary `SHOTS-TEMP` patch as before and restore it, then check 0 markers remain). Save screenshots to the scratchpad.

- [ ] **Step 6: Commit**

```bash
git add packages/shared/src/domain/follow-ups.ts tests/unit/follow-ups.test.ts "src/app/g/[gymSlug]/marketing/first-follow-up.tsx" "src/app/g/[gymSlug]/marketing/lead-forms.tsx" "src/app/g/[gymSlug]/marketing/add-enquiry.tsx" "src/app/g/[gymSlug]/layout.tsx" "src/app/g/[gymSlug]/marketing/page.tsx"
git commit -m "feat(marketing): set the first follow-up when adding a lead"
```

---

### Task 6: App: tabs, notification routing, data hooks, the pending call

**Files:**
- Modify: `mobile/src/nav/tabs.ts` (TabKey `"followups"`; `TAB_META.followups = { title: "Follow-ups", icon: "call-outline", iconActive: "call" }`; `ALL_TABS` puts `"followups"` right after `"members"`; `GymFlags` gains `followUps?: boolean`; `tabsFor` FRONT_DESK with `followUps` → `["dashboard","members","followups","classes","more"]`; `routesFor` OWNER/MANAGER with `followUps` add `"followups"`)
- Modify: `mobile/src/lib/inbox-queries.ts` (`targetRoute(target, role, gym?, type?)`: a `LEAD_NEW` or `LEAD_FOLLOW_UP_DUE` item opens `/followups` when `routesFor(role, gym)` includes it; otherwise as today) and its caller `mobile/src/app/(app)/more/notifications.tsx`
- Create: `mobile/src/lib/follow-up-queries.ts`
- Test: `mobile/tests/follow-ups.test.tsx` (new; this task adds the non-UI tests), `mobile/tests/staff.test.tsx` (tab expectations)

**Interfaces:**
- Consumes: Task 4 contract names `staffFollowUps`, `staffLeadOutcome`, `staffLeadWhatsapp`, `CurrentGym.followUps`.
- Produces:
  - `useFollowUps(q: { scope?: FollowUpScope; day?: FollowUpDay })` — `gymKey(slug, "staff", "followups", q)`, `meta: { sensitive: true }`, `placeholderData: keepPreviousData`.
  - `useRecordOutcome()` — mutation `(v: { leadId: string; body: RequestOf<"staffLeadOutcome">["body"] })`; on success invalidates `gymKey(slug, "staff")` (list and dashboard).
  - `useLeadWhatsapp()` — mutation `(leadId: string) => { waUrl }`.
  - `type FollowUpLead = ResponseOf<"staffFollowUps">["leads"][number]`, `type DoneLead = ResponseOf<"staffFollowUps">["doneToday"][number]`.
  - Pending call (memory only): `markCallStarted(leadId: string, now = Date.now()): void`, `takeReturnedCall(now = Date.now()): string | null` (returns the lead id once if within `CALL_RETURN_WINDOW_MS = 2 * 60 * 60 * 1000`, then clears; null otherwise), `useCallReturn(onReturn: (leadId: string) => void)` (AppState `active` → `takeReturnedCall`).

- [ ] **Step 1: Write the failing tests**

```ts
// mobile/tests/staff.test.tsx — replace the OWNER expectation and add:
it("follow-ups: a tab for the front desk, a route without a tab for owners and managers", () => {
  expect(tabsFor("FRONT_DESK", { followUps: true })).toEqual(["dashboard", "members", "followups", "classes", "more"]);
  expect(tabsFor("FRONT_DESK", { followUps: false })).toEqual(["dashboard", "members", "classes", "more"]);
  expect(tabsFor("OWNER", { followUps: true })).toEqual(["dashboard", "members", "classes", "alerts", "more"]);
  expect(routesFor("OWNER", { followUps: true })).toContain("followups");
  expect(routesFor("MANAGER", { followUps: false })).not.toContain("followups");
  expect(routesFor("TRAINER", { followUps: true })).not.toContain("followups");
});
// mobile/tests/follow-ups.test.tsx
it("lead notifications open Follow-ups only where the role has it", () => {
  expect(targetRoute(null, "FRONT_DESK", { followUps: true }, "LEAD_FOLLOW_UP_DUE")).toBe("/followups");
  expect(targetRoute(null, "OWNER", { followUps: true }, "LEAD_NEW")).toBe("/followups");
  expect(targetRoute(null, "OWNER", { followUps: false }, "LEAD_NEW")).toBeNull();
  expect(targetRoute("alerts", "OWNER", { followUps: true }, "PAYMENT_OVERDUE")).toBe("/alerts");
});
it("remembers a call for two hours, once", () => {
  markCallStarted("l1", 1_000);
  expect(takeReturnedCall(1_000 + 60_000)).toBe("l1");
  expect(takeReturnedCall(1_000 + 60_000)).toBeNull();
  markCallStarted("l2", 0);
  expect(takeReturnedCall(2 * 60 * 60 * 1000 + 1)).toBeNull();
});
```

- [ ] **Step 2: Run and watch them fail**

Run: `cd /c/superkalai/crm-admin-portal/mobile && npx jest tests/staff.test.tsx tests/follow-ups.test.tsx`
Expected: FAIL — `followups` missing from tabs; `markCallStarted` not exported.

- [ ] **Step 3: Implement the tab rules, `targetRoute`, the hooks and the pending call.** Add a placeholder route file `mobile/src/app/(app)/followups.tsx` (Task 7 fills it) so the tab declared in `ALL_TABS` has a screen.

- [ ] **Step 4: Run the app's whole test suite**

Run: `cd /c/superkalai/crm-admin-portal/mobile && npx jest`
Expected: PASS, all suites.

- [ ] **Step 5: Commit**

```bash
git add mobile/src/nav/tabs.ts mobile/src/lib/inbox-queries.ts "mobile/src/app/(app)/more/notifications.tsx" mobile/src/lib/follow-up-queries.ts "mobile/src/app/(app)/followups.tsx" mobile/tests/staff.test.tsx mobile/tests/follow-ups.test.tsx
git commit -m "feat(app): follow-ups tab rules, data hooks and call return"
```

---

### Task 7: App: the Follow-ups screen and the outcome sheet

**Files:**
- Modify: `mobile/src/app/(app)/followups.tsx` (the screen)
- Create: `mobile/src/components/follow-ups/lead-card.tsx`, `mobile/src/components/follow-ups/outcome-sheet.tsx`, `mobile/src/components/follow-ups/notice.tsx`
- Test: `mobile/tests/follow-ups.test.tsx` (screen tests; mocks as in `staff-shop.test.tsx`: expo-router, safe-area, `global.fetch` by `"METHOD /path"`, `__setSessionForTests` with `followUps: true`; mock `react-native`'s `Linking.openURL` with `jest.spyOn`)

**Interfaces:**
- Consumes: Task 1 texts and rules (`outcomesFor`, `laterToday`, `defaultChoice`, `defaultTime`, `dueChip`, `lastContactText`, `nextStepText`, `savedText`, `DAY_OFFSETS`, labels); Task 6 hooks and pending call.
- Produces: default export screen; `OutcomeSheet({ lead, from: "call" | "done", onClose, onSaved(text) })`; `Notice({ text })` (a polite live-region banner that hides after 4 s).

Screen layout (canvas board 1, in the app's own components and Ionicons): `Screen` title "Follow-ups" with pull to refresh; scope switch Mine / Everyone (`ChipGroup`; initial from the server's `scope`); day chips with counts "Overdue 2" / "Today 5" / "Tomorrow 3" (initial = server's `day`); "X of Y done today"; cards; on Today, a "Done today" header and rows `name · outcome label · next step text`; empty state "Nobody to call" with the day name. Card: name, `StatusChip` stage, `Unassigned` chip when `unassigned` and scope mine, phone, source, due (`whenText`), `dueChip` (Overdue red, Due now amber), note, last contact text, buttons Call (primary, `call-outline`), WhatsApp (secondary, `logo-whatsapp`), Done (ghost). Call → `markCallStarted(id)` then `Linking.openURL("tel:" + digits)`. WhatsApp → mutation, then `Linking.openURL(waUrl)`; an error shows with `FormError` on the card. Done → sheet `from: "done"`. `useCallReturn` → sheet `from: "call"` for that lead if it is in the current data (else ignore). One sheet at a time.

Sheet: `Modal` bottom sheet like `renew-sheet.tsx`; title per `from`; outcome chips from `outcomesFor(stage)`; for TALKED/NO_ANSWER/BUSY a "Next follow-up" chip row (Later today only when `laterToday` is non-null) + time field (`HH:mm`, default `defaultTime(dated ? dueAt : null)`) + date field for Pick a date; for TRIAL a "Trial day" chip row (Tomorrow default; Later today hidden) without time; for NOT_INTERESTED the text "The lead moves to Lost. You can reopen it on the web." instead; Note field; Save (disabled until an outcome is chosen). Save → `useRecordOutcome` with `fromCall: from === "call"`; success → close, `onSaved(savedText(...))`; error → `FormError` with the server's message, sheet stays open.

- [ ] **Step 1: Write the failing screen tests**

```ts
it("lists today's calls with counts, progress and done today", async () => {
  routes["GET /staff/follow-ups"] = LIST; // scope mine, day today, counts {2,2,1}, progress {1,3}, two leads, one done
  await show(<FollowUpsScreen />);
  expect(await screen.findByText("Arun Kumar")).toBeTruthy();
  expect(screen.getByText("Today 2")).toBeTruthy();
  expect(screen.getByText("1 of 3 done today")).toBeTruthy();
  expect(screen.getByText("Unassigned")).toBeTruthy();
  expect(screen.getByText("Not contacted yet")).toBeTruthy();
  expect(screen.getByText("Done today")).toBeTruthy();
});
it("Call dials and the sheet opens on return; saving shows the toast", async () => {
  routes["POST /staff/leads/l1/outcome"] = { outcome: "NO_ANSWER", nextFollowUpAt: "2026-12-28T05:30:00.000Z", trialStartDate: null, lost: false };
  await show(<FollowUpsScreen />);
  fireEvent.press(await screen.findByLabelText("Call Arun Kumar"));
  expect(openURL).toHaveBeenCalledWith("tel:+919876543210");
  act(() => appStateListener("active"));
  expect(await screen.findByText("How did the call go?")).toBeTruthy();
  fireEvent.press(screen.getByText("No answer"));
  expect(screen.getByLabelText("Tomorrow")).toHaveProp("accessibilityState", expect.objectContaining({ selected: true }));
  fireEvent.press(screen.getByText("Save"));
  await waitFor(() => expect(calls.find((c) => c.path === "/staff/leads/l1/outcome")?.body).toMatchObject({ outcome: "NO_ANSWER", fromCall: true, dueAt: expect.stringMatching(/T\d\d:\d\d$/) }));
  expect(await screen.findByText(/^Saved\. Next call with Arun:/)).toBeTruthy();
});
it("Done opens 'What happened?'; a trial asks for the day only; a lead in a trial has no trial option", async () => {
  await show(<FollowUpsScreen />); // LIST: l1 Arun Kumar (NEW), l2 Meena R (TRIAL_BOOKED)
  fireEvent.press(await screen.findByLabelText("Done with Arun Kumar"));
  expect(screen.getByText("What happened?")).toBeTruthy();
  fireEvent.press(screen.getByText("Booked a free trial"));
  expect(screen.getByText("Trial day")).toBeTruthy();
  expect(screen.queryByLabelText("Time")).toBeNull();
  fireEvent.press(screen.getByText("Cancel"));
  fireEvent.press(screen.getByLabelText("Done with Meena R"));
  expect(screen.queryByText("Booked a free trial")).toBeNull();
});
it("WhatsApp logs then opens the chat; a read-only refusal shows the server's message", async () => {
  routes["POST /staff/leads/l1/whatsapp"] = { waUrl: "https://wa.me/919876543210" };
  await show(<FollowUpsScreen />);
  fireEvent.press(await screen.findByLabelText("WhatsApp Arun Kumar"));
  await waitFor(() => expect(openURL).toHaveBeenCalledWith("https://wa.me/919876543210"));
  openURL.mockClear();
  failWith("POST /staff/leads/l1/whatsapp", 409, { error: { code: "read_only", message: "This gym is read-only." } });
  fireEvent.press(screen.getByLabelText("WhatsApp Arun Kumar"));
  expect(await screen.findByText("This gym is read-only.")).toBeTruthy();
  expect(openURL).not.toHaveBeenCalled();
});
```
(`failWith(key, status, body)` extends the test's fetch mock to answer one route with an error status. Card buttons carry accessibility labels `Call <name>`, `WhatsApp <name>`, `Done with <name>`; the sheet has a `Cancel` ghost button and a time field labelled `Time`. Mock `AppState.addEventListener` with `jest.spyOn` capturing the listener as `appStateListener`; fake the time with `jest.useFakeTimers({ now: new Date("2026-12-27T05:30:00Z") })` where defaults depend on it.)

- [ ] **Step 2: Run and watch them fail** — `cd mobile && npx jest tests/follow-ups.test.tsx` → FAIL (placeholder screen renders nothing).

- [ ] **Step 3: Implement the screen, card, sheet and notice.**

- [ ] **Step 4: Run the app's whole suite and typecheck**

Run: `cd /c/superkalai/crm-admin-portal/mobile && npx jest && npx tsc --noEmit`
Expected: PASS; no type errors.

- [ ] **Step 5: Commit**

```bash
git add "mobile/src/app/(app)/followups.tsx" mobile/src/components/follow-ups mobile/tests/follow-ups.test.tsx
git commit -m "feat(app): follow-ups list with call, WhatsApp and the after-call sheet"
```

---

### Task 8: App: the Dashboard card

**Files:**
- Create: `mobile/src/components/follow-ups/dashboard-card.tsx`
- Modify: `mobile/src/app/(app)/dashboard.tsx` (card above the stats when `d.followUps` is present)
- Test: `mobile/tests/follow-ups.test.tsx` (add)

**Interfaces:**
- Consumes: `ResponseOf<"staffDashboard">["followUps"]`; Task 1 `whenText`, `dueChip`; Task 6 `markCallStarted`.
- Produces: `FollowUpsCard({ data: NonNullable<…>; tz: string })`.

Card (canvas board 4): header "Follow-ups"; big "N to call" (N = `toCall`; "Nobody to call today" when 0); "N overdue" red chip when `overdue > 0`; "X of Y done"; the next lead (name, due `whenText`) with a Call button (`markCallStarted` + dial; the sheet opens when they return to the Follow-ups screen — the card itself only dials and then opens `/followups` so the return lands there); "Open follow-ups" → `router.push("/followups")`.

- [ ] **Step 1: Write the failing test**

```ts
it("the dashboard shows the follow-ups card and opens the list", async () => {
  routes["GET /staff/dashboard"] = { ...DASHBOARD, followUps: { scope: "everyone", toCall: 4, overdue: 1, done: 2, total: 6, next: { id: "l1", name: "Arun Kumar", phone: "+919876543210", dueAt: "2026-12-27T05:30:00.000Z" } } };
  await show(<DashboardTab />);
  expect(await screen.findByText("4 to call")).toBeTruthy();
  expect(screen.getByText("1 overdue")).toBeTruthy();
  expect(screen.getByText("2 of 6 done")).toBeTruthy();
  fireEvent.press(screen.getByText("Open follow-ups"));
  expect(mockPush).toHaveBeenCalledWith("/followups");
});
it("no card when the server sends no follow-ups", async () => {
  routes["GET /staff/dashboard"] = DASHBOARD; // older server: no followUps key
  await show(<DashboardTab />);
  expect(await screen.findByText("Check-ins today")).toBeTruthy();
  expect(screen.queryByText("Open follow-ups")).toBeNull();
});
```

- [ ] **Step 2: Run and watch it fail** — `cd mobile && npx jest tests/follow-ups.test.tsx` → FAIL ("4 to call" not found).

- [ ] **Step 3: Implement the card and place it.**

- [ ] **Step 4: Run the whole app suite and typecheck** — `npx jest && npx tsc --noEmit` → PASS.

- [ ] **Step 5: Commit**

```bash
git add mobile/src/components/follow-ups/dashboard-card.tsx "mobile/src/app/(app)/dashboard.tsx" mobile/tests/follow-ups.test.tsx
git commit -m "feat(app): follow-ups card on the dashboard"
```

---

### Task 9: Whole-branch checks

**Files:** none new.

- [ ] **Step 1: Full suites**

Run (PowerShell): `Set-Location C:\superkalai\crm-admin-portal; npx vitest run --project unit` then `npx vitest run --project integration`; Bash: `npx tsc --noEmit && npx eslint .`; `cd mobile && npx jest && npx tsc --noEmit`.
Expected: all green. Any failure, including one not caused by this branch, is reported by name.

- [ ] **Step 2: Look at the app screens** — render the Follow-ups screen, the sheet (both titles) and the Dashboard card in the jest environment is not visual; instead run the app on the user's phone only if they ask (a new APK needs their go-ahead). Report that the app part is verified by tests and needs a build.

- [ ] **Step 3: Final review** per superpowers:executing-plans (review package from `git merge-base main HEAD`; note the base branch is the stacked `feat/add-enquiry-shortcut` at `346ed7b`, so cut the package from `346ed7b`).

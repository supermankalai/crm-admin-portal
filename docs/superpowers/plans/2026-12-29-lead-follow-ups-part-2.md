# Lead follow-ups Part 2 (automatic WhatsApp) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The gym's WhatsApp number answers new enquiries, reminds them twice, looks after trial visitors, and puts a lead on Follow-ups only when a person is needed.

**Architecture:** One pure function, `planLeadAutomation`, decides everything from a lead's facts, the gym's settings and "now". A jobs-worker step applies its decisions every minute: start, queue, finish, stop. Lead messages go through the existing outbox, which now accepts a lead instead of a member. The webhook keeps "this number replied at this time" (never text). The follow-ups API and the web and phone screens read the new lead fields.

**Tech Stack:** Next.js 16 server services, Prisma 7 / Postgres (RLS, hand-written SQL migrations), vitest (unit and integration on the test DB), Expo app with jest-expo, zod schemas in `packages/shared`.

**Spec:** `docs/superpowers/specs/2026-12-29-lead-follow-ups-part-2-design.md`. Read it, and the two specs it builds on.

## Global Constraints

- All times and day boundaries in the gym's time zone (`gym.timezone`). Use the helpers in `packages/shared/src/domain/dates.ts`: `localDate`, `localTime`, `localDateTime`, `addDays`, `diffDays`, `dayBounds`.
- Lead messages are sent only between 08:00 and 21:00 gym time.
- Never store reply text. A reply's sender number lives only in the pending webhook row and is cleared when it is processed.
- Old APKs must keep working.
  - `lastContact.kind` stays exactly `CALL | WHATSAPP | NOTE`.
  - Every new API field is optional or nullable.
  - Don't change existing field meanings, except that `lastContact` now ignores `automatic` activities (spec).
- Agreement for lead messages is `whatsappUpdatesAt` set, `whatsappUpdates` true, and `whatsappUpdatesAt` later than the latest opt-out for that phone in the gym (leads' `waOptOutAt`, members' `whatsappOptOutAt`).
- No catching up: a message is only for an event after that kind's `enabledAt`, inside its window.
- Template names `gp_<kind lowercased>_<n>`. LEAD_FIRST, LEAD_REMINDER_1, LEAD_REMINDER_2, TRIAL_AFTER and TRIAL_MISSED are submitted as MARKETING. TRIAL_BOOKED and TRIAL_TOMORROW are submitted as UTILITY. The four member kinds stay UTILITY.
- Copy is sentence case and plain words. Exact strings are quoted in the spec and in this plan.
- **Tests and databases:** never run `db:seed` or `prisma/seed.ts`. Integration tests use the test DB only, through `npx vitest run --project integration …`. Don't run e2e. Don't migrate the user's dev DB.
- **Running tools:** run vitest from PowerShell; run `npx tsc --noEmit` and `npx eslint <paths>` from Bash. Mobile: from `mobile/`, `npx jest --forceExit <file>`, `npx tsc --noEmit`, `npx eslint src tests`.
- **Git:**
  - Stage explicit paths only: `git -c core.safecrlf=false add -- <paths>`.
  - Never stage the root `package.json` change or untracked files that aren't yours.
  - Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
  - No merge, push, deploy or APK without the user's go-ahead.

## Review Focus

1. **A NEW lead with `autoStatus` null must still show as "New enquiry".** Prisma `{ not: "RUNNING" }` on a nullable column drops NULL rows, which would hide every lead. Test: Task 8, "a New lead without a sequence is still listed".
2. **Late-night enquiry.** A lead agreeing at 23:30 gets First reply at 08:00 the next day, and Reminder 1 the day after that, not two hours later. Test: Task 2, "late-night enquiry".
3. **Replies.** The same reply delivered twice, or several replies, count once: one activity, the follow-up not pulled again, and `repliedToday` counted once. Test: Task 6, "a second reply changes nothing".
4. **A reply after Reminder 1 was queued but before it sent.** The sender's re-check cancels it. Test: Task 4, "a queued reminder is cancelled at send time after a reply".
5. **Old-shaped responses.** A follow-ups response without the new fields still renders in the app, and an automatic activity never becomes the old app's "WhatsApp opened". Tests: Task 8, "lastContact ignores automatic activities"; Task 10, "renders an old-shaped response".

---

### Task 1: Shared domain (kinds, wording, windows, activity kinds)

**Files:**
- Modify: `packages/shared/src/domain/whatsapp.ts`
- Modify: `packages/shared/src/domain/marketing.ts` (`LEAD_ACTIVITY_KINDS`, `LEAD_ACTIVITY_LABELS`)
- Test: `tests/unit/whatsapp-domain.test.ts`

**Interfaces:**
- Produces:
  - `WA_KINDS`: the 4 existing kinds plus `"LEAD_FIRST","LEAD_REMINDER_1","LEAD_REMINDER_2","TRIAL_BOOKED","TRIAL_TOMORROW","TRIAL_AFTER","TRIAL_MISSED"`.
  - `WA_MEMBER_KINDS` (the 4 existing kinds) and `WA_LEAD_KINDS` (the 7 new ones), as const arrays.
  - `type WaLeadKind`.
  - `WA_ENQUIRY_KINDS = ["LEAD_FIRST","LEAD_REMINDER_1","LEAD_REMINDER_2"]` and `WA_TRIAL_KINDS = ["TRIAL_BOOKED","TRIAL_TOMORROW","TRIAL_AFTER","TRIAL_MISSED"]`.
  - `WA_KIND_LABEL` entries: "First reply", "Reminder 1", "Reminder 2", "Trial booked", "Trial is tomorrow", "After the trial", "Missed the trial".
  - `WA_PLACEHOLDERS`: `["name","gym"]` for the 6 lead kinds that have no date; `["name","gym","date"]` for TRIAL_BOOKED.
  - `WA_DEFAULT_BODY`: the spec's table wording, verbatim.
  - `WA_SAMPLE_VALUES.date = "Wed 31 Dec"`.
  - `WA_CATEGORY: Record<WaKind, "UTILITY" | "MARKETING">` (values per Global Constraints).
  - `WA_TIMING: Record<WaLeadKind, string>`, the card timing lines:
    - "Right away when a lead is added. After 9 pm it waits until 8 am."
    - "Next day, 10 AM, if nothing has happened."
    - "Day 3, 10 AM. The last message before the call task."
    - "Right away when a trial is booked."
    - "The evening before, 6 PM."
    - "2 hours after their first trial check-in."
    - "The day after the trial ends with no visit, 10 AM."
  - `inQuietHours(kind, hour)` for lead kinds uses the 08–21 window (the existing default branch).
  - `isLeadKind(kind: WaKind): kind is WaLeadKind`.
  - `LEAD_ACTIVITY_KINDS` gains `"WHATSAPP_AUTO","WHATSAPP_REPLY","AUTO_STOPPED"`, labelled "WhatsApp sent automatically", "Replied on WhatsApp", "Automatic messages stopped".

- [ ] **Step 1: Write failing tests** in `tests/unit/whatsapp-domain.test.ts`:

```ts
it("has the seven lead kinds with their wording and category", () => {
  expect(WA_LEAD_KINDS).toEqual(["LEAD_FIRST","LEAD_REMINDER_1","LEAD_REMINDER_2","TRIAL_BOOKED","TRIAL_TOMORROW","TRIAL_AFTER","TRIAL_MISSED"]);
  expect(WA_DEFAULT_BODY.LEAD_FIRST).toBe("Hi {name}, thanks for asking about {gym}! Your first workout here is free. Reply to this message and we will help you pick a day.");
  expect(WA_CATEGORY.TRIAL_BOOKED).toBe("UTILITY");
  expect(WA_CATEGORY.LEAD_REMINDER_2).toBe("MARKETING");
  expect(templateName("LEAD_REMINDER_1", 2)).toBe("gp_lead_reminder_1_2");
});
it("every lead default passes checkBody and fills only its placeholders", () => {
  for (const k of WA_LEAD_KINDS) expect(checkBody(k, WA_DEFAULT_BODY[k]).errors).toEqual([]);
  expect(fillParams("TRIAL_BOOKED", { name: "Priya", gym: "G", date: "Wed 31 Dec" }).map((p) => p.name)).toEqual(["name","gym","date"]);
});
it("lead kinds keep the 08:00–21:00 window", () => {
  expect(inQuietHours("TRIAL_TOMORROW", 7)).toBe(true);
  expect(inQuietHours("TRIAL_TOMORROW", 20)).toBe(false);
  expect(inQuietHours("LEAD_FIRST", 21)).toBe(true);
});
```

- [ ] **Step 2: Run:** `npx vitest run --project unit tests/unit/whatsapp-domain.test.ts`. Expected: FAIL (`WA_LEAD_KINDS` is not exported).
- [ ] **Step 3: Implement** the Produces list in the two files. Then run `npx tsc --noEmit` from Bash. Every `Record<WaKind, …>` and `Record<LeadActivityKind, …>` in the repo must now have entries; add them (the web activity icon maps, for example) with the labels above.
- [ ] **Step 4: Run** the test file again. Expected: PASS. `npx tsc --noEmit` is clean except for Prisma-enum errors that Task 3 resolves. Note in the ledger any that remain.
- [ ] **Step 5: Commit** `feat(whatsapp): lead message kinds, wording and activity kinds`.

### Task 2: `planLeadAutomation`, the pure planner

**Files:**
- Create: `packages/shared/src/domain/lead-automation.ts`
- Test: `tests/unit/lead-automation.test.ts`

**Interfaces:**
- Consumes: Task 1 kinds; `classifyWaError` (existing); date helpers.
- Produces:

```ts
export type LeadAutoStatus = "RUNNING" | "STOPPED" | "FINISHED";
export type LeadAutoEndReason = "REPLIED" | "TRIAL_BOOKED" | "TALKED" | "JOINED" | "LOST" | "OPTED_OUT" | "NO_CONSENT"
  | "STAFF" | "NO_WHATSAPP" | "DISCONNECTED" | "FIRST_NOT_SENT" | "CALL_TASK";
export type OutboxFact = { status: string; createdAt: Date; sentAt: Date | null; errorCode: number | null };
export type LeadAutoFacts = {
  id: string; stage: LeadStage; agreedAt: Date | null; agreed: boolean; latestOptOutAt: Date | null;
  autoOffAt: Date | null; autoStatus: LeadAutoStatus | null; autoStartedAt: Date | null; autoShiftDays: number;
  repliedAt: Date | null; staffContactAt: Date | null;   // latest non-automatic CALL/WHATSAPP/NOTE
  talkedAt: Date | null;                                  // latest app outcome TALKED or BUSY
  hasFollowUp: boolean; phoneTaken: boolean;
  outbox: Partial<Record<WaLeadKind, OutboxFact>>;        // enquiry rows, and the current trial's rows
  trial: { membershipId: string; bookedAt: Date; startDate: DateString; endDate: DateString; visitedAt: Date | null } | null;
};
export type LeadAutoSettings = { connected: boolean; kinds: Record<WaLeadKind, { on: boolean; live: boolean; enabledAt: Date | null }> };
export type LeadAutoAction =
  | { type: "start" }
  | { type: "queue"; kind: WaLeadKind; dedupeKey: string; notAfter: Date }
  | { type: "finish"; sent: number; setFollowUp: boolean }   // note: `No reply to ${sent} WhatsApp message(s)`
  | { type: "stop"; reason: LeadAutoEndReason; followUpNote: string | null };
export type PlannedStep = { at: Date; label: string };      // "WhatsApp: Reminder 1", "Call task: no reply to 3 WhatsApp messages"
export function planLeadAutomation(f: LeadAutoFacts, s: LeadAutoSettings, now: Date, tz: string):
  { actions: LeadAutoAction[]; upcoming: PlannedStep[]; blocked: string | null };
export function enquiryOf(f: LeadAutoFacts, s: LeadAutoSettings): number;   // 1 + reminders on, for "(2 of 3)"
export function resumeShiftDays(f: LeadAutoFacts, s: LeadAutoSettings, now: Date, tz: string): number;
export const LEAD_NOTES = { noReply: (n: number) => string, replied: "Replied on WhatsApp", unreachable: "WhatsApp didn't reach them — call them", cameForTrial: "Came for the trial, not joined yet" };
```

- The rules are in the spec's "The messages", "The enquiry sequence" and "Trial messages" sections.
- Dedupe keys: `lead-first:<id>`, `lead-r1:<id>`, `lead-r2:<id>`, `trial-booked:<mid>`, `trial-tomorrow:<mid>:<startDate>`, `trial-after:<mid>`, `trial-missed:<mid>`.
- `blocked` is null when the lead could get messages. Otherwise it is one of: "No WhatsApp agreement yet", "WhatsApp isn't connected", "Automatic messages are stopped for this lead", "They replied STOP".
- Order of checks for a RUNNING sequence, first match wins:
  1. opted out → OPTED_OUT;
  2. no agreement → NO_CONSENT;
  3. `autoOffAt` set → STAFF;
  4. LOST → LOST;
  5. JOINED → JOINED;
  6. TRIAL_BOOKED or TRIAL_VISITED → TRIAL_BOOKED;
  7. `repliedAt` after start → REPLIED;
  8. `talkedAt` after start → TALKED;
  9. not connected → DISCONNECTED;
  10. First reply FAILED with `classifyWaError(code) === "permanent"` → NO_WHATSAPP, with `followUpNote: LEAD_NOTES.unreachable`;
  11. First reply FAILED for any other reason, or EXPIRED, CANCELLED or missing → FIRST_NOT_SENT.
- `autoShiftDays` is added to the dates of every step that has no outbox row yet, and to the call task.

- [ ] **Step 1: Write failing tests** in `tests/unit/lead-automation.test.ts`, with a `facts()` / `settings()` builder (all kinds on, live, enabledAt a week ago; connected). Use TZ `Asia/Kolkata` and times built with `localDateTime`. One `it` per case:
  - "starts a fresh agreed NEW lead": `actions` equal `[{type:"start"},{type:"queue",kind:"LEAD_FIRST",dedupeKey:"lead-first:L1",notAfter: now+24h}]`.
  - "doesn't start": one case each for agreement older than 24 h; agreement before First reply's `enabledAt`; staff contact logged; phoneTaken; First reply off; First reply not live; opted out after agreeing. Each gives `actions` `[]`.
  - "a STOP before a fresh tick doesn't block it": `latestOptOutAt` before `agreedAt` → starts.
  - "late-night enquiry": First reply sent at 08:00 on D+1, `now` = D+2 10:00 → queue LEAD_REMINDER_1 with notAfter D+2 21:00. At D+1 10:00 → no reminder.
  - "call task day by reminders on" (both, R1 only, R2 only, neither → F+4, F+2, F+4, F+1 at 10:00) → `{type:"finish", sent, setFollowUp}`.
  - "finish never replaces a staff follow-up": `hasFollowUp` → `setFollowUp: false`.
  - "an expired reminder keeps the next step's date": R1 EXPIRED, now F+3 10:00 → queue R2.
  - "stops in order": one case per reason in the order above, with the exact reason. NO_WHATSAPP carries "WhatsApp didn't reach them — call them".
  - "Trial booked is queued for a booking after enabledAt, not before".
  - "Trial is tomorrow at 18:00 the day before; skipped when Trial booked was queued less than 12 hours before 18:00".
  - "After the trial 2 hours after the first check-in; nothing for a check-in at 19:30".
  - "Missed the trial at 10:00 the day after the end with no visit".
  - "trial messages ignore the enquiry sequence's stop but respect autoOff and opt-out".
  - "upcoming lists the next steps with labels": a RUNNING lead after First reply gives "WhatsApp: Reminder 1", "WhatsApp: Reminder 2", "Call task: no reply to 3 WhatsApp messages".
  - "resume shift": stopped by STAFF on F+0, resumed on F+5 → `resumeShiftDays` = 4, so R1 comes at F+5 10:00 (or F+6 if now is past 10:00).
- [ ] **Step 2: Run:** `npx vitest run --project unit tests/unit/lead-automation.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `lead-automation.ts` to the interface above. No I/O; everything comes from the facts.
- [ ] **Step 4: Run** the file. Expected: PASS.
- [ ] **Step 5: Commit** `feat(leads): pure planner for automatic lead messages`.

### Task 3: Database (enums, lead fields, outbox for leads, SQL functions)

**Files:**
- Modify: `prisma/schema.prisma`
- Create:
  - `prisma/migrations/20261229120000_lead_auto_enums/migration.sql`: `ALTER TYPE … ADD VALUE` for `WaKind` (7), `LeadActivityKind` (3) and `WaConsentSource` (`META_FORM`); `CREATE TYPE "LeadAutoStatus" AS ENUM ('RUNNING','STOPPED','FINISHED')`.
  - `prisma/migrations/20261229120100_lead_auto/migration.sql`: columns, constraint, indexes and the two functions.
- Test: `tests/integration/whatsapp-db.test.ts`

**Interfaces:**
- Produces:
  - `Lead` columns: `whatsappUpdatesAt DateTime?`, `whatsappUpdatesSource WaConsentSource?`, `whatsappUpdatesById String?`, `waOptOutAt DateTime?`, `waRepliedAt DateTime?`, `autoOffAt DateTime?`, `autoOffById String?`, `autoStatus LeadAutoStatus?`, `autoStartedAt DateTime?`, `autoEndedAt DateTime?`, `autoEndReason String?`, `autoShiftDays Int @default(0)` (all timestamps `@db.Timestamptz(3)`). Indexes `@@index([gymId, autoStatus])` and `@@index([gymId, whatsappUpdatesAt])`.
  - `WhatsAppTemplate.enabledAt DateTime?`. The migration sets it to `now()` where `enabled`.
  - `WhatsAppMessage.memberId String?`, plus `leadId String?` with relation `lead Lead? @relation(fields: [gymId, leadId], references: [gymId, id], onDelete: Cascade, onUpdate: Restrict)` and `Lead.waMessages WhatsAppMessage[]`. Constraint `CHECK (("memberId" IS NULL) <> ("leadId" IS NULL))`. Index `@@index([gymId, leadId, createdAt])`.
  - `app_join_form_submit` (same signature):
    - when `p_whatsapp`, the insert also sets `"whatsappUpdatesAt" = now()` and `"whatsappUpdatesSource" = 'JOIN_FORM'`;
    - on resubmit, `p_whatsapp` sets `whatsappUpdates`, and sets `whatsappUpdatesAt` and the source only where `whatsappUpdatesAt IS NULL`.
  - `app_meta_lead_create` gains a trailing `p_whatsapp boolean`:
    - on a new lead: `"whatsappUpdates" = p_whatsapp`, and when true `"whatsappUpdatesAt" = COALESCE(p_created, now())` and source `'META_FORM'`. Ruling: use Meta's created time, the moment the person agreed, so imported old leads never start. The spec said "row created"; this is the truthful variant.
    - on a repeat: set the agreement where `whatsappUpdatesAt IS NULL`.
  - Both functions: `DROP FUNCTION` with the old signature, `CREATE`, then `REVOKE ALL … FROM PUBLIC`, as the existing migrations do.
- Run `npx prisma generate` after editing the schema.

- [ ] **Step 1: Write failing tests** in `tests/integration/whatsapp-db.test.ts`:
  - "an outbox row needs exactly one of member and lead": creating with both, or with neither, throws (check-constraint violation).
  - "the join form records when and how the lead agreed": `submitJoinForm` with `whatsappUpdates: true` gives `whatsappUpdatesAt` within 5 s of now and source `JOIN_FORM`. Without the tick, both are null.
- [ ] **Step 2: Run:** `npx vitest run --project integration tests/integration/whatsapp-db.test.ts`. Expected: FAIL. The test DB is rebuilt from migrations by the global setup, so the new columns don't exist yet.
- [ ] **Step 3: Implement** the schema, both migrations, and `npx prisma generate`. Update `meta/process.ts` to pass `${m.whatsapp}` as the new last argument (Task 7 adds `whatsapp` to `mapMetaLead`; until then pass `false`).
- [ ] **Step 4: Run** the test file, then `npx tsc --noEmit`. Expected: PASS. The TS errors that remain are places reading `WhatsAppMessage.memberId` as a string; Task 4 fixes them. Record that in the ledger.
- [ ] **Step 5: Commit** `feat(db): lead automation fields, outbox for leads, agreement times`.

### Task 4: Outbox and sender for leads; template submission

**Files:**
- Modify:
  - `src/server/services/whatsapp/queue.ts`: `cannotMessageLead`, `queueLeadMessage`, `cancelQueued` with `leadId`.
  - `src/server/services/whatsapp/send.ts`: claim `leadId`; phone from `leadCrypto`; WHATSAPP_AUTO on send.
  - `src/server/services/whatsapp/templates.ts`: `kindOf` regex `/^gp_([a-z_]+?)_(\d+)$/` validated against `WA_KINDS`; `enabledAt` on switch-on; category; `submitMissingKinds`.
  - `src/server/whatsapp/graph.ts` and `tests/support/fake-whatsapp.ts`: `createTemplate(…, { name, body, examples, category })`.
  - `src/server/services/whatsapp/jobs.ts`: a step that calls `submitMissingKinds` for connected gyms with fewer template rows than `WA_KINDS.length`.
  - `src/server/services/whatsapp/history.ts`: keep `where: { memberId }`; no change beyond types.
  - `src/server/services/whatsapp/connect.ts`: on disconnect, stop RUNNING sequences with DISCONNECTED (`autoStatus: "STOPPED", autoEndReason: "DISCONNECTED", autoEndedAt: now`).
- Test: `tests/integration/whatsapp-queue.test.ts`, `tests/integration/whatsapp-templates.test.ts`

**Interfaces:**
- Consumes: Task 1 kinds; Task 3 columns.
- Produces:
  - `cannotMessageLead(tx: Tx, gymId: string, leadId: string, kind: WaLeadKind): Promise<string | null>`. Reasons: `not_connected`, `switched_off`, `no_wording`, `lead_removed`, `no_consent`, `opted_out`, `stopped` (autoOff), `closed` (LOST/JOINED), `sequence_over` (enquiry kind while `autoStatus !== "RUNNING"`), `trial_over` (trial kind and the stage no longer fits the kind). Same checks at queue time and at send time.
  - `queueLeadMessage(tx: Tx, gymId: string, input: { leadId: string; kind: WaLeadKind; dedupeKey: string; values?: Record<string,string>; notAfter: Date; now?: Date }): Promise<"queued" | "skipped">`. It adds `name` (lead first name) and `gym`; TRIAL_BOOKED gets `date` = the trial start date in the gym's format.
  - `cancelQueued(tx, gymId, { memberId?, leadId?, kinds?, dedupePrefix? }, reason)`.
  - On a successful lead send, in the same update: `addActivity(tx, gymId, leadId, "WHATSAPP_AUTO", { automatic: true, body: \`WhatsApp sent automatically: ${WA_KIND_LABEL[kind]}\`, data: { kind, messageId: row.id } })`.
  - `submitMissingKinds(run: WaRunner, graph: WhatsAppGraph, conn: WaConn): Promise<number>` runs `ensureTemplateRows` and submits only rows created by that call.
  - `saveTemplate` sets `enabledAt = now` when `enabled` goes false→true.
  - `submitVersion` passes `WA_CATEGORY[kind]`.

- [ ] **Step 1: Write failing tests:**
  - whatsapp-queue: "a lead message is queued with the lead's name and sent to the lead's phone". Set up an agreed lead (set the agreement columns directly), `queueLeadMessage(… "LEAD_FIRST" …)`, then `sendDue`. Expect `graph.sent[0].to` to be the lead's number and status SENT. A WHATSAPP_AUTO activity exists with body "WhatsApp sent automatically: First reply".
  - whatsapp-queue: "a queued reminder is cancelled at send time after a reply". Queue LEAD_REMINDER_1 on a RUNNING lead, set `autoStatus` STOPPED, `sendDue` → CANCELLED with statusReason `sequence_over`.
  - whatsapp-queue: "a lead who never agreed, or replied STOP later, is skipped". Each case gives `"skipped"`.
  - whatsapp-templates: "new kinds are submitted once with their category". `submitMissingKinds` on a gym with only the 4 member rows creates 7 templates; `graph.created` categories are MARKETING for LEAD_FIRST and UTILITY for TRIAL_BOOKED. A second call submits nothing.
  - whatsapp-templates: "switching on records enabledAt". `saveTemplate` with `enabled: true` sets `enabledAt`; saving again while on keeps it.
- [ ] **Step 2: Run:** `npx vitest run --project integration tests/integration/whatsapp-queue.test.ts tests/integration/whatsapp-templates.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the Produces list.
- [ ] **Step 4: Run** both files, plus `tests/integration/whatsapp-jobs.test.ts` (it must stay green), and `npx tsc --noEmit`. Expected: PASS, clean.
- [ ] **Step 5: Commit** `feat(whatsapp): send automatic messages to leads`.

### Task 5: The planner step in the jobs worker

**Files:**
- Create: `src/server/services/whatsapp/lead-automation.ts`
- Modify: `src/server/services/whatsapp/jobs.ts` (a "leads" step per connected gym, before "send"; add `leads` counters to `WhatsAppJobsResult`)
- Test: `tests/integration/lead-automation.test.ts`

**Interfaces:**
- Consumes: `planLeadAutomation` (Task 2); `queueLeadMessage` and `cancelQueued` (Task 4).
- Produces:
  - `runLeadAutomation(db: OwnerClient, gymId: string, now: Date): Promise<{ started: number; queued: number; finished: number; stopped: number }>`.
  - `leadAutomationFacts(tx: Tx, gymId: string, leadIds: string[], now: Date): Promise<Map<string, LeadAutoFacts>>`, shared with Task 9's view.
  - `leadAutomationSettings(tx: Tx, gymId: string): Promise<LeadAutoSettings>`.
  - `applyStop(tx: Tx, gymId: string, leadId: string, reason: LeadAutoEndReason, now: Date, followUpNote?: string | null)`. It sets STOPPED, the reason and `autoEndedAt`; cancels queued enquiry kinds; when there's a note, sets `nextFollowUpAt = now`, the note and `followUpNotifiedAt = null`, and logs `FOLLOW_UP_SET` (automatic). Handlers in Task 7 use it too.
- Candidates, at most 500 per gym per run:
  - `autoStatus = RUNNING`;
  - `autoStatus IS NULL AND stage = NEW AND whatsappUpdatesAt >= now-24h`;
  - `stage IN (TRIAL_BOOKED, TRIAL_VISITED) AND whatsappUpdatesAt IS NOT NULL AND trialMembershipId IS NOT NULL`.
- Each lead's actions run in one `db.$transaction`:
  - `start` sets RUNNING and `autoStartedAt = now`;
  - `queue` calls `queueLeadMessage`;
  - `finish` sets FINISHED, CALL_TASK and `autoEndedAt`, and, when `setFollowUp`, the follow-up now with `LEAD_NOTES.noReply(sent)`;
  - `stop` calls `applyStop`.
- `phoneTaken`: another lead in the gym with the same `phoneBlindIndex` that is RUNNING or has a LEAD_FIRST row created in the last 30 days. Candidates are taken oldest `whatsappUpdatesAt` first, and only one starts per phone per run.
- `talkedAt`: the latest CALL or NOTE activity whose `data.outcome` is TALKED or BUSY.
- `staffContactAt`: the latest non-automatic CALL, WHATSAPP or NOTE.

- [ ] **Step 1: Write failing tests** in `tests/integration/lead-automation.test.ts`. Use the fixture pattern of `whatsapp-jobs.test.ts`: gym A connected, every kind on and live with `enabledAt` a week ago.
  - "a join-form lead who agreed gets First reply on the next run, once". Two runs give one row with key `lead-first:<id>` and `autoStatus` RUNNING.
  - "an Add enquiry lead who agreed starts too". Set the agreement columns directly; Task 7 adds the form path.
  - "a lead that existed before the message was switched on never starts". Agreement time is before `enabledAt`.
  - "day 4 sets the call task". Mark First reply, R1 and R2 SENT at F, F+1 and F+3; run at F+4 10:05 → FINISHED, follow-up ≈ now, note "No reply to 3 WhatsApp messages".
  - "a staff follow-up is never replaced". Same, with `nextFollowUpAt` set → unchanged, status FINISHED.
  - "booking a trial stops the reminders and queues Trial booked". Call `bookTrial`, run → STOPPED TRIAL_BOOKED; queued R1 CANCELLED; one `trial-booked:<mid>` row.
  - "First reply not on WhatsApp sets the call". Mark First reply FAILED with errorCode 131026, run → STOPPED NO_WHATSAPP, note "WhatsApp didn't reach them — call them".
  - "disconnecting stops running sequences": `disconnectWhatsApp` → STOPPED DISCONNECTED.
- [ ] **Step 2: Run:** `npx vitest run --project integration tests/integration/lead-automation.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the module and the jobs step.
- [ ] **Step 4: Run** this file and `tests/integration/whatsapp-jobs.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(leads): jobs step that runs the automatic lead messages`.

### Task 6: Replies and STOP from leads

**Files:**
- Modify: `src/server/services/whatsapp/webhook.ts`
- Test: `tests/integration/lead-automation.test.ts` (new `describe("replies")`)

**Interfaces:**
- Consumes: `applyStop` (Task 5).
- Produces:
  - `keepOnlyNeeded` keeps `{ from, timestamp, reply: true }` for every incoming message that isn't a STOP word, and `{ from, stop: true }` for STOP. No `text`, `button` or other keys are stored.
  - `applyReply(db, gymId, from: string, at: Date, now: Date)`:
    - match by `phoneBlindIndex` among leads with an open stage that have an outbox row with `sentAt >= now-30d`; pick the latest `sentAt`;
    - skip if `waRepliedAt` is set and there's no staff CALL or NOTE outcome after it;
    - else set `waRepliedAt = at`, log `WHATSAPP_REPLY` (automatic, body "Replied on WhatsApp"), and if RUNNING call `applyStop(…, "REPLIED")`;
    - set the follow-up to `now` with note "Replied on WhatsApp" when it is null or later than now; clear `followUpNotifiedAt`.
  - `optOutByPhone` also updates leads with that phone (`whatsappUpdates: false`, `waOptOutAt: now`), stops RUNNING ones with OPTED_OUT, and cancels their queued messages (`cancelQueued(…, { leadId })`).

- [ ] **Step 1: Write failing tests:**
  - "a reply is stored without its text". `storeWhatsAppWebhook` with a signed payload whose message has `text.body: "ok see you"`. The stored payload JSON has no `"ok see you"` and no `text` key. After `processWebhookEvents` the payload is `{}`.
  - "a reply stops the reminders and puts the lead on Follow-ups". A RUNNING lead with First reply SENT replies → STOPPED REPLIED; queued R1 CANCELLED; follow-up ≈ now, note "Replied on WhatsApp"; one WHATSAPP_REPLY.
  - "a second reply changes nothing". Process the same reply twice → one WHATSAPP_REPLY; `waRepliedAt` unchanged.
  - "trial messages keep going after a reply". A TRIAL_BOOKED lead replies; the queued `trial-tomorrow` row stays QUEUED.
  - "a reply from a number we never messaged is ignored". Nothing changes.
  - "STOP switches off the lead and the member with that phone". Lead `whatsappUpdates` is false and `waOptOutAt` set; member opted out; the lead's queued rows CANCELLED.
- [ ] **Step 2: Run:** `npx vitest run --project integration tests/integration/lead-automation.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the file and `tests/integration/whatsapp-jobs.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(whatsapp): notice lead replies and STOP, never keeping the text`.

### Task 7: Agreement and stops in the lead flows

**Files:**
- Modify:
  - `packages/shared/src/validation/marketing.ts`: `whatsappAgreed: z.boolean().default(false)` in `leadFields`.
  - `packages/shared/src/domain/meta.ts`: `mapMetaLead` returns `whatsapp: boolean`.
  - `src/server/services/marketing/meta/process.ts`: pass `m.whatsapp`.
  - `src/server/services/marketing/leads.ts`: `createLead`, `updateLead` and `markLostInTx`; new `stopAutomatic` and `resumeAutomatic`.
  - `src/server/services/marketing/follow-ups.ts`: `recordCallOutcome` stops on TALKED or BUSY.
  - `src/server/services/marketing/trial.ts`: `bookTrialInTx` stops with TRIAL_BOOKED; `optInFromLead` with source.
  - `src/server/services/marketing/tracking.ts`: `onMembershipSold` stops with JOINED; `optInFromLead` with source.
  - `src/server/services/whatsapp/consent.ts`: `optInFromLead(tx, memberId, source: "JOIN_FORM" | "STAFF" | "META_FORM")`.
  - `src/app/join/[gymSlug]/join-form.tsx`: the tick wording.
  - `src/app/g/[gymSlug]/marketing/actions.ts`: `stopAutomaticAction` and `resumeAutomaticAction`.
- Test: `tests/integration/marketing-leads.test.ts`, `tests/unit/web-leads.test.ts` (or the existing meta mapping unit test file)

**Interfaces:**
- Consumes: `applyStop` (Task 5); `resumeShiftDays` (Task 2).
- Produces:
  - `createLead`, when `whatsappAgreed`, sets `whatsappUpdates: true`, `whatsappUpdatesAt: now`, `whatsappUpdatesSource: "STAFF"` and `whatsappUpdatesById: ctx.staffId`. When the phone already has an open lead, it records the agreement there only if that lead has none.
  - `updateLead` compares against `lead.whatsappUpdatesAt !== null`:
    - false→true sets all four;
    - true→false clears all four, calls `applyStop(…, "NO_CONSENT")` if RUNNING, and cancels queued lead rows;
    - an old tick (flag true, time null) with input false changes nothing.
    - Audit `lead.whatsapp_agreed` or `lead.whatsapp_withdrawn`.
  - `stopAutomatic(ctx, { leadId }, meta)` needs `leads.manage`. It sets `autoOffAt` and `autoOffById`, calls `applyStop(…, "STAFF")` if RUNNING, cancels queued lead rows, and logs `AUTO_STOPPED` with body `Automatic messages stopped by ${staff name}`.
  - `resumeAutomatic(ctx, { leadId }, meta)` clears `autoOffAt`. If `autoStatus = STOPPED` with reason STAFF, it sets RUNNING and `autoShiftDays = resumeShiftDays(…)`. It logs `AUTO_STOPPED` with body "Automatic messages turned back on".
  - `mapMetaLead`: `whatsapp` is true when a disclaimer with `checkbox_key` containing "whatsapp" (case-insensitive) is checked, or a `field_data` entry whose name contains "whatsapp" has a value in `yes|true|checked|1` (case-insensitive).
  - The join page tick label: "Send me WhatsApp messages from {gym} about my free trial and my membership (welcome, receipts, renewal reminders). Reply STOP to end them." `{gym}` is the gym name already on the page.

- [ ] **Step 1: Write failing tests:**
  - marketing-leads: "Add enquiry records the WhatsApp agreement". `createLead({ …, whatsappAgreed: true })` gives the four fields, source STAFF.
  - marketing-leads: "unticking withdraws and stops". A RUNNING lead, `updateLead` with false → fields null, STOPPED NO_CONSENT.
  - marketing-leads: "an old join-page tick survives an edit". `whatsappUpdates` true and time null, `updateLead` with false → still true.
  - marketing-leads: "staff can stop and turn back on". `stopAutomatic` → `autoOffAt` set, STOPPED STAFF, AUTO_STOPPED logged. `resumeAutomatic` → RUNNING, `autoShiftDays` ≥ 0.
  - marketing-leads: "Talked in the app stops the reminders". `recordCallOutcome` with TALKED on a RUNNING lead → STOPPED TALKED.
  - marketing-leads: "booking a trial carries the agreement with its source". The prospect member's `whatsappOptInSource` is STAFF for a staff-ticked lead.
  - unit: `mapMetaLead([], [{ checkbox_key: "whatsapp_ok", is_checked: "1" }]).whatsapp === true`; `mapMetaLead([{ name: "can_we_whatsapp_you", values: ["Yes"] }]).whatsapp === true`; and false for a checked "terms" box.
- [ ] **Step 2: Run** `npx vitest run --project integration tests/integration/marketing-leads.test.ts` and the unit file. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** both files, plus `marketing-trial.test.ts`, `marketing-follow-ups.test.ts` and `meta-leads-in.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(leads): WhatsApp agreement on enquiries, and the steps that stop reminders`.

### Task 8: Follow-ups API and the "Came for the trial" task

**Files:**
- Modify:
  - `src/server/services/marketing/follow-ups.ts`:
    - `dueWhere` excludes running sequences;
    - `cardsFor` gains `lastContact` without automatic activities, plus `autoWhatsApp`, `repliedAt` and `canReadReplies`;
    - `followUpSummary` gains `autoWhatsApp`.
  - `packages/shared/src/api/schemas.ts`: `followUpLeadSchema` and `followUpSummarySchema`, optional fields.
  - `src/server/notifications/index.ts` (`leadAlerts`): the "Came for the trial" task.
  - The web Leads page's "Follow-ups due" box query (find it with `grep -rn "Follow-ups due" src`): apply the same New-lead rule, so a lead with a running sequence and no date isn't shown.
- Test: `tests/integration/marketing-follow-ups.test.ts`, `tests/integration/mobile-follow-ups.test.ts`

**Interfaces:**
- Produces, as API fields:
  - `FollowUpLead.autoWhatsApp?: { at: string; kind: WaLeadKind; step: 1 | 2 | 3 | null; of: number | null } | null`. It is the latest outbox row for the lead with `sentAt`. `step` and `of` are set for enquiry kinds (`of = enquiryOf(…)`), null for trial kinds.
  - `FollowUpLead.repliedAt?: string | null`: `waRepliedAt` when it is later than the latest staff CALL or NOTE outcome, else null.
  - `FollowUpLead.canReadReplies?: boolean`: the connection's `coexistence`.
  - `followUpSummary().autoWhatsApp?: { sentToday: number; repliedToday: number }`, gym-wide: lead outbox rows with `sentAt` today, and leads with `waRepliedAt` today (gym day).
  - `dueWhere`'s New branch becomes `{ stage: "NEW", nextFollowUpAt: null, createdAt: range, OR: [{ autoStatus: null }, { autoStatus: { not: "RUNNING" } }] }`. Keep the null branch explicit (Review Focus 1).
  - `cardsFor`'s contacts query adds `automatic: false`.
  - `leadAlerts`, after the trial-ended block: for leads in TRIAL_VISITED with `nextFollowUpAt` null, a trial membership `endDate >= today`, and local `today >= addDays(localDate(trialVisitedAt), 2)` at or after 10:00:
    - set the follow-up to now with note "Came for the trial, not joined yet";
    - log `FOLLOW_UP_SET` (automatic) with `data: { task: "came_for_trial", membershipId }`;
    - skip leads that already have that activity for the membership.

- [ ] **Step 1: Write failing tests:**
  - marketing-follow-ups: "a New lead without a sequence is still listed" (autoStatus null) and "a New lead with a running sequence isn't".
  - mobile-follow-ups: "lastContact ignores automatic activities". A lead with only a WHATSAPP_AUTO activity has `lastContact: null`.
  - mobile-follow-ups: "the list says what WhatsApp sent and who replied". R2 sent → `autoWhatsApp.step` 2, `of` 3. `waRepliedAt` after the last outcome → `repliedAt` set; after a later TALKED outcome → null.
  - mobile-follow-ups: "the dashboard counts today's automatic messages and replies". 2 sent today and 1 yesterday, 1 reply today → `{ sentToday: 2, repliedToday: 1 }`.
  - marketing-follow-ups: "a trial visitor not joined after 2 days gets a call task, once". Run `leadAlerts` (through its exported runner as the existing tests do) twice → one FOLLOW_UP_SET with that note. Staff clearing it doesn't bring it back.
- [ ] **Step 2: Run** both files. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** both files and `tests/unit/follow-ups.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(follow-ups): automatic WhatsApp and replies in the list, trial-visit call task`.

### Task 9: Web screens (WhatsApp page, lead page, Add enquiry and Edit lead)

**Files:**
- Modify:
  - `src/server/services/whatsapp/templates.ts`: `templateList` returns `group`, `timing`, `sentThisMonth` and `waiting` per kind.
  - `src/server/services/whatsapp/usage.ts`: the per-kind table includes the new kinds, and adds `leadsReplied` this month.
  - `src/app/g/[gymSlug]/marketing/whatsapp/page.tsx` and `whatsapp-client.tsx`: an "Enquiries and trials" group (the 7 cards, with the intro line from the canvas) above a "Members" group (today's 4); a header figure "N leads replied".
  - `src/server/services/marketing/queries.ts`:
    - `getLead` gains `automation: LeadAutomationView`;
    - activities of WHATSAPP_AUTO carry their outbox status;
    - `leadFormOptions` gains `autoFirstReply: boolean` (connected, LEAD_FIRST on and live).
  - `src/app/g/[gymSlug]/marketing/leads/[leadId]/page.tsx`: the "Coming up by itself" panel, Stop / Turn back on buttons, history labels.
  - `src/app/g/[gymSlug]/marketing/lead-forms.tsx` and `first-follow-up.tsx`: the tick and "Let WhatsApp follow up first".
- Create: `src/server/services/marketing/lead-automation-view.ts`
- Test: `tests/integration/lead-automation.test.ts` (`describe("lead page")`), `tests/integration/whatsapp-portal.test.ts`

**Interfaces:**
- Consumes: `leadAutomationFacts`, `leadAutomationSettings` (Task 5); `planLeadAutomation` (Task 2).
- Produces:
  - `type LeadAutomationView = { agreement: { at: Date; source: "JOIN_FORM" | "STAFF" | "META_FORM"; by: string | null } | null; oldTickOnly: boolean; blocked: string | null; stopped: { at: Date; by: string | null } | null; upcoming: { at: Date; label: string }[]; canStop: boolean; canResume: boolean }`.
  - `leadAutomationView(tx: Tx, ctx: TenantContext, leadId: string): Promise<LeadAutomationView>`.
  - Panel copy:
    - title "Coming up by itself";
    - agreement line "Agreed to WhatsApp messages on the join page, 28 Dec" (sources: "on the join page", "on Add enquiry", "on a Facebook / Instagram form");
    - button "Stop automatic messages for {firstName}" / "Turn automatic messages back on";
    - footer "All of this stops if {firstName} replies, books a trial, joins, is moved to Lost or you save a call as “Talked”.";
    - the old-tick note "Ticked on the join page for membership updates only".
  - Add enquiry: the tick "Agreed to get WhatsApp messages", with the hint "Ask them first. They get the First reply right away, and reminders if they don't answer." shown only when `autoFirstReply`. When ticked and `autoFirstReply`, First follow-up offers "Let WhatsApp follow up first" as its first and default choice, and sends `followUp: null`.

- [ ] **Step 1: Write failing tests:**
  - lead-automation "lead page": "the panel lists what's coming". For a RUNNING lead after First reply, `upcoming` labels are ["WhatsApp: Reminder 1", "WhatsApp: Reminder 2", "Call task: no reply to 3 WhatsApp messages"], with `agreement.source` set. For a lead without agreement, `blocked` is "No WhatsApp agreement yet".
  - whatsapp-portal: "the page lists 11 messages in two groups, with counts". `templateList` gives 7 `group: "LEADS"` and 4 `"MEMBERS"`; one SENT lead row this month gives `sentThisMonth` 1 for that kind.
- [ ] **Step 2: Run** both files. Expected: FAIL.
- [ ] **Step 3: Implement** the services, then the pages in the canvas's look with the app's existing components (shadcn/ui, the current WhatsApp card component).
- [ ] **Step 4: Run** both files, `npx tsc --noEmit`, and `npx eslint src/app/g/[gymSlug]/marketing src/server/services`. Expected: PASS and clean. Open `/g/<slug>/marketing/whatsapp` and a lead page on the user's running dev server, if it is up, and look at them. Don't start or stop the user's server.
- [ ] **Step 5: Commit** `feat(web): enquiry and trial messages on the WhatsApp page, lead page and Add enquiry`.

### Task 10: Phone app lines

**Files:**
- Modify:
  - `packages/shared/src/domain/follow-ups.ts`: text helpers.
  - `mobile/src/components/follow-ups/lead-card.tsx`: the sent line and the replied block.
  - `mobile/src/components/follow-ups/dashboard-card.tsx`: the Dashboard line.
- Test: `tests/unit/follow-ups.test.ts` (helpers), `mobile/tests/follow-ups.test.tsx`

**Interfaces:**
- Consumes: the Task 8 fields.
- Produces:
  - `autoWhatsAppText(a: { at: Date; kind: WaLeadKind; step: number | null; of: number | null }, now: Date, tz: string): string`:
    - enquiry: `WhatsApp sent automatically ${day}, ${clock} (${step} of ${of})`;
    - trial: `WhatsApp sent automatically ${day} (${WA_KIND_LABEL[kind]})`;
    - `day` is "today", "yesterday" or `on ${dayMonth(date)}`, as `lastContactText` does.
  - `repliedText(at: Date, now: Date, tz: string): string` gives "Replied on WhatsApp, 9:42 AM" today, else "Replied on WhatsApp yesterday, 9:42 AM" or "… on 28 Dec, 9:42 AM".
  - `repliedHint(canRead: boolean)` gives "Read it in the gym's WhatsApp, then answer" or "Call them back".
  - `autoSummaryText(sentToday: number)` gives "GymPilot sent N WhatsApp messages to enquiries today", singular "message" for 1.
  - Lead card: the replied block (green, chat icon, text plus hint) above the buttons when `repliedAt`. The sent line, with a muted chat icon, under the note when `autoWhatsApp`.
  - Dashboard card: a divider row with the text and an "M replied" chip, hidden when both are 0 or the field is absent.

- [ ] **Step 1: Write failing tests:**
  - unit: the three helpers with fixed dates in `Asia/Kolkata`, for example `autoWhatsAppText({ at: 10:00 today, kind: "LEAD_REMINDER_1", step: 2, of: 3 }, …) === "WhatsApp sent automatically today, 10:00 AM (2 of 3)"`, and the trial form on 28 Dec.
  - mobile: "shows what WhatsApp sent and that they replied" renders a lead with both fields and finds the texts and "Read it in the gym's WhatsApp, then answer".
  - mobile: "renders an old-shaped response" renders a lead without the new fields: no sent line, no replied block, no crash.
  - mobile: "the dashboard card shows today's automatic messages" checks the text and "3 replied", and that the line is absent when `autoWhatsApp` is missing.
- [ ] **Step 2: Run** `npx vitest run --project unit tests/unit/follow-ups.test.ts`, and from `mobile/`, `npx jest --forceExit tests/follow-ups.test.tsx > <scratch>/jest.log 2>&1`, then read the tail. Expected: FAIL.
- [ ] **Step 3: Implement.** Use the app's `Text`, `useTheme` tokens and Ionicons (`chatbubble-ellipses-outline`). No raw colours: the `no-raw-colours` test must pass.
- [ ] **Step 4: Run** the same tests, then from `mobile/` the full `npx jest --forceExit`, `npx tsc --noEmit` and `npx eslint src tests`. Expected: all pass. ESLint has only the 2 old warnings.
- [ ] **Step 5: Commit** `feat(app): automatic WhatsApp and replies on Follow-ups and the Dashboard`.

### Task 11: Docs and full check

**Files:**
- Modify: `docs/MARKETING.md`; the WhatsApp owner guide (find it with `grep -ril "WhatsApp" docs src/app/help | head`); the Help page if it lists the WhatsApp messages.

- [ ] **Step 1: Write the docs:**
  - the seven messages and their timing;
  - the stop rules;
  - reading replies needs the WhatsApp Business app connection;
  - how to add a WhatsApp consent checkbox to a Meta form (key containing "whatsapp");
  - older apps don't show the new lines.
- [ ] **Step 2: Run the full check:**
  - `npx vitest run --project unit` and `npx vitest run --project integration`, each with output redirected to a scratch log; read the tails;
  - `npx tsc --noEmit`;
  - `npx eslint .`;
  - mobile jest, tsc and eslint.
  - Expected: all green (record counts).
- [ ] **Step 3: Commit** `docs: automatic WhatsApp to enquiries and trials`.

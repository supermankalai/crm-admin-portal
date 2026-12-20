import "server-only";
import { createId } from "@paralleldrive/cuid2";
import { addDays, diffDays, fromDateString, localDateTime, type DateString } from "@/domain/dates";
import { parseImportDate, splitFullName, type ImportRow } from "@/domain/member-import";
import { formatMemberNumber } from "@/domain/member-search";
import { checkLimit, limitMessage } from "@/domain/plan-limits";
import { recordAuditMany, type AuditEvent } from "@/server/audit/tenant-audit";
import { phoneBlindIndex } from "@/server/crypto";
import type { Tx } from "@/server/db/context";
import { ValidationError } from "@/server/errors";
import { assertWithinLimit, planLimitsOf } from "@/server/plan/limits";
import type { RequestMeta } from "@/server/security/request-meta";
import { assertCan, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";
import { memberSchema, type MemberInput } from "@/lib/validation/members";
import { emergencyOrNull, newCheckInCode } from "./commands";
import { isUniqueViolation, memberCrypto, todayFor } from "./shared";

/**
 * Bulk member import (owners only). The browser reads the CSV/Excel file into rows; here every
 * row is validated again, checked against the gym's members and plans, and the valid ones are
 * created in one transaction. Rows with errors are skipped and reported, never half-imported.
 * Imported memberships carry over the member's existing period: no invoice or payment is made.
 */

const FIELD_LABELS: Record<string, string> = {
  firstName: "First name",
  lastName: "Last name",
  email: "Email",
  phone: "Phone",
  address: "Address",
  dateOfBirth: "Date of birth",
  healthNotes: "Health notes",
  emergencyContact: "Emergency contact",
};

const DATE_HINT = "use DD/MM/YYYY or YYYY-MM-DD";

type PlanRow = { id: string; name: string; type: string; priceMinor: number; durationDays: number; classCredits: number | null };

export type MembershipState = "active" | "upcoming" | "expired";

type ValidRow = {
  member: MemberInput;
  joinedOn: DateString | null;
  membership: { plan: PlanRow; startDate: DateString; endDate: DateString; classCredits: number | null; state: MembershipState } | null;
};

export type ImportRowResult = {
  line: number;
  name: string;
  status: "ready" | "warning" | "error";
  messages: string[];
  plan: { name: string; startDate: DateString; endDate: DateString; state: MembershipState } | null;
};

type CheckedRow = ImportRowResult & { value: ValidRow | null; emailKey: string | null; phoneIndex: string | null };

/** The checks that need only the row itself (plus the gym's plans and today's date). */
function checkRowShape(row: ImportRow, plans: Map<string, PlanRow>, today: DateString): { value: ValidRow | null; errors: string[]; warnings: string[]; name: string } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const split = row.fullName ? splitFullName(row.fullName) : null;
  const firstName = row.firstName ?? split?.firstName ?? "";
  const lastName = row.lastName ?? split?.lastName ?? "";
  const name = `${firstName} ${lastName}`.trim() || `Row ${row.line}`;

  const dob = parseImportDate(row.dateOfBirth);
  if (dob === "invalid") errors.push(`Date of birth: ${DATE_HINT}`);
  const parsed = memberSchema.safeParse({
    firstName,
    lastName,
    email: row.email ?? "",
    phone: row.phone ?? "",
    address: row.address ?? "",
    dateOfBirth: dob === "invalid" ? "" : (dob ?? ""),
    healthNotes: row.healthNotes ?? "",
    emergencyContact: { name: row.emergencyName ?? "", phone: row.emergencyPhone ?? "", relation: row.emergencyRelation ?? "" },
  });
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const label = FIELD_LABELS[String(issue.path[0])] ?? "Row";
      errors.push(issue.path[0] === "lastName" && split && !row.lastName ? 'Last name: the "Name" column has one word only. Add a last name or initial.' : `${label}: ${issue.message}`);
    }
  }

  const joinedOn = parseImportDate(row.memberSince);
  if (joinedOn === "invalid") errors.push(`Member since: ${DATE_HINT}`);
  else if (joinedOn && (joinedOn > today || joinedOn < "1950-01-01")) errors.push("Member since: must be a past date");

  let membership: ValidRow["membership"] = null;
  const hasMembershipCells = Boolean(row.membershipStart || row.membershipEnd || row.classCredits);
  if (!row.plan) {
    if (hasMembershipCells) errors.push("Plan: give the plan name for this membership, or leave the membership columns empty");
  } else {
    const plan = plans.get(row.plan.trim().toLowerCase());
    const start = parseImportDate(row.membershipStart);
    const end = parseImportDate(row.membershipEnd);
    if (!plan) errors.push(`Plan: "${row.plan}" is not one of your plans. Create it under Plans first, or fix the name.`);
    if (start === null) errors.push("Membership start: needed when a plan is given");
    if (start === "invalid") errors.push(`Membership start: ${DATE_HINT}`);
    if (end === "invalid") errors.push(`Membership end: ${DATE_HINT}`);
    const credits = row.classCredits ? Number(row.classCredits) : null;
    if (credits !== null && (!Number.isInteger(credits) || credits < 0 || credits > 10_000)) errors.push("Class credits left: use a whole number");

    if (plan && start && start !== "invalid" && end !== "invalid") {
      const endDate = end ?? addDays(start, plan.durationDays - 1);
      if (start < "2000-01-01" || start > addDays(today, 365)) errors.push("Membership start: must be from 2000 onwards and at most a year from today");
      else if (endDate < start) errors.push("Membership end: must be on or after the start");
      else if (diffDays(start, endDate) > 3660) errors.push("Membership end: the membership can last at most 10 years");
      else {
        if (credits !== null && plan.classCredits === null) warnings.push(`Class credits left: ignored, "${plan.name}" is not a class pack`);
        const state: MembershipState = endDate < today ? "expired" : start > today ? "upcoming" : "active";
        if (state === "expired") warnings.push(`Membership ended on ${endDate}: imported as history, the member shows as expired`);
        membership = { plan, startDate: start, endDate, classCredits: plan.classCredits === null ? null : (credits ?? plan.classCredits), state };
      }
    }
  }

  return { value: errors.length || !parsed.success ? null : { member: parsed.data, joinedOn: joinedOn === "invalid" ? null : joinedOn, membership }, errors, warnings, name };
}

/** All checks, including duplicates within the file and against the gym's current members. */
async function checkRows(tx: Tx, ctx: TenantContext, rows: ImportRow[]): Promise<CheckedRow[]> {
  const today = todayFor(ctx);
  const planRows = await tx.membershipPlan.findMany({ where: { deletedAt: null }, select: { id: true, name: true, type: true, priceMinor: true, durationDays: true, classCredits: true } });
  const plans = new Map(planRows.map((p) => [p.name.trim().toLowerCase(), p]));

  const checked = rows.map((row): CheckedRow => {
    const { value, errors, warnings, name } = checkRowShape(row, plans, today);
    // Raw email too, so a row with other errors still reports a duplicate email at the same time.
    const emailKey = (value?.member.email ?? row.email?.trim())?.toLowerCase() || null;
    const phoneIndex = value?.member.phone ? phoneBlindIndex(ctx.gym.id, value.member.phone) : null;
    const plan = value?.membership ? { name: value.membership.plan.name, startDate: value.membership.startDate, endDate: value.membership.endDate, state: value.membership.state } : null;
    return { line: row.line, name, status: errors.length ? "error" : warnings.length ? "warning" : "ready", messages: [...errors, ...warnings], plan, value, emailKey, phoneIndex };
  });

  const emails = [...new Set(checked.flatMap((r) => (r.emailKey ? [r.emailKey] : [])))];
  const phones = [...new Set(checked.flatMap((r) => (r.phoneIndex ? [r.phoneIndex] : [])))];
  const existing = await tx.member.findMany({
    where: { deletedAt: null, OR: [{ emailKey: { in: emails } }, { phoneBlindIndex: { in: phones } }] },
    select: { memberNumber: true, emailKey: true, phoneBlindIndex: true },
  });
  const byEmail = new Map(existing.flatMap((m) => (m.emailKey ? [[m.emailKey, m.memberNumber] as const] : [])));
  const byPhone = new Map(existing.flatMap((m) => (m.phoneBlindIndex ? [[m.phoneBlindIndex, m.memberNumber] as const] : [])));

  const emailInFile = new Map<string, number>();
  const phoneInFile = new Map<string, number>();
  for (const r of checked) {
    if (r.emailKey) {
      const taken = byEmail.get(r.emailKey);
      const earlier = emailInFile.get(r.emailKey);
      if (taken !== undefined) fail(r, `Email: a member with this email already exists (${formatMemberNumber(taken)})`);
      else if (earlier !== undefined) fail(r, `Email: same as row ${earlier}. Each member needs their own email.`);
      else if (r.status !== "error") emailInFile.set(r.emailKey, r.line);
    }
    if (r.phoneIndex && r.status !== "error") {
      const taken = byPhone.get(r.phoneIndex);
      const earlier = phoneInFile.get(r.phoneIndex);
      if (taken !== undefined) warn(r, `Phone: same number as existing member ${formatMemberNumber(taken)}. Imported anyway; check it isn't the same person.`);
      else if (earlier !== undefined) warn(r, `Phone: same number as row ${earlier}. Imported anyway (for example a family sharing a phone).`);
      else phoneInFile.set(r.phoneIndex, r.line);
    }
  }
  return checked;
}

function fail(r: CheckedRow, message: string) {
  r.status = "error";
  r.value = null;
  r.messages.unshift(message);
}

function warn(r: CheckedRow, message: string) {
  if (r.status === "ready") r.status = "warning";
  r.messages.push(message);
}

function publicRow({ line, name, status, messages, plan }: CheckedRow): ImportRowResult {
  return { line, name, status, messages, plan };
}

/** Dry run: what would happen, row by row. Nothing is written. */
export async function previewMemberImport(ctx: TenantContext, rows: ImportRow[]) {
  assertCan(ctx, "members.import");
  return inTenant(ctx, async (tx) => {
    const checked = await checkRows(tx, ctx, rows);
    const importable = checked.filter((r) => r.status !== "error").length;
    const used = await tx.member.count({ where: { deletedAt: null, prospect: false } }); // trial visitors don't count
    const limit = checkLimit(planLimitsOf(ctx), "members", used, importable);
    return {
      rows: checked.map(publicRow),
      importable,
      withMembership: checked.filter((r) => r.value?.membership).length,
      limit: { allowed: limit.allowed, remaining: limit.remaining, message: limit.allowed ? null : limitMessage(planLimitsOf(ctx), "members") },
    };
  });
}

/** Create every valid row in one transaction. Rows with errors are skipped and returned. */
export async function importMembers(ctx: TenantContext, rows: ImportRow[], meta: RequestMeta) {
  assertCan(ctx, "members.import");
  try {
    return await inTenant(
      ctx,
      async (tx) => {
        const checked = await checkRows(tx, ctx, rows);
        const valid = checked.flatMap((r) => (r.value ? [{ line: r.line, ...r.value }] : []));
        if (!valid.length) throw new ValidationError("None of the rows can be imported. Fix the errors in the file and upload it again.");
        await assertWithinLimit(ctx, tx, "members", valid.length);

        const counter = await tx.gymCounter.update({
          where: { gymId_key: { gymId: ctx.gym.id, key: "member" } },
          data: { value: { increment: valid.length } },
          select: { value: true },
        });
        const firstNumber = counter.value - valid.length + 1;
        const created = valid.map((v, i) => ({ ...v, id: createId(), memberNumber: firstNumber + i }));

        await tx.member.createMany({
          data: created.map(({ id, memberNumber, member, joinedOn }) => {
            const crypto = memberCrypto(ctx.gym.id, id);
            return {
              id,
              gymId: ctx.gym.id,
              memberNumber,
              firstName: member.firstName,
              lastName: member.lastName,
              email: member.email,
              phoneEnc: crypto.enc("phone", member.phone),
              phoneBlindIndex: phoneBlindIndex(ctx.gym.id, member.phone),
              addressEnc: crypto.enc("address", member.address),
              dateOfBirthEnc: crypto.enc("dateOfBirth", member.dateOfBirth),
              emergencyContactEnc: crypto.encEmergency(emergencyOrNull(member.emergencyContact)),
              healthNotesEnc: crypto.enc("healthNotes", member.healthNotes),
              checkInCode: newCheckInCode(),
              ...(joinedOn ? { joinedAt: localDateTime(joinedOn, "12:00", ctx.gym.timezone) } : {}),
            };
          }),
        });

        const memberships = created.flatMap(({ id, membership }) => (membership ? [{ memberId: id, membershipId: createId(), ...membership }] : []));
        if (memberships.length) {
          await tx.membership.createMany({
            data: memberships.map((m) => ({
              id: m.membershipId,
              gymId: ctx.gym.id,
              memberId: m.memberId,
              planId: m.plan.id,
              startDate: fromDateString(m.startDate),
              endDate: fromDateString(m.endDate),
              priceMinor: m.plan.priceMinor,
              classCreditsRemaining: m.classCredits,
            })),
          });
        }

        const lastNumber = counter.value;
        const events: AuditEvent[] = [
          { action: "member.import", entityType: "Member", changes: { imported: created.length, memberships: memberships.length, skipped: checked.length - created.length, firstNumber, lastNumber } },
          ...created.map(({ id, memberNumber, line }) => ({ action: "member.create", entityType: "Member", entityId: id, changes: { memberNumber, source: "import", line } })),
          ...memberships.map((m) => ({ action: "membership.import", entityType: "Membership", entityId: m.membershipId, changes: { plan: m.plan.name, startDate: m.startDate, endDate: m.endDate } })),
        ];
        await recordAuditMany(tx, ctx, events, meta);

        return {
          imported: created.length,
          memberships: memberships.length,
          firstNumber,
          lastNumber,
          skipped: checked.filter((r) => r.status === "error").map(publicRow),
        };
      },
      { timeoutMs: 60_000 }
    );
  } catch (error) {
    // Someone added a member with the same email between the check and the insert.
    if (isUniqueViolation(error, "emailKey")) throw new ValidationError("A member with one of these emails was just added. Upload the file again to re-check it.");
    throw error;
  }
}

import { formatInvoiceNumber, outstanding } from "./billing";
import { addDays, diffDays, type DateString } from "./dates";
import { formatMemberNumber } from "./member-search";
import { formatMoney } from "./money";
import { normalisePhone } from "./phone";

/**
 * Pending payments: what members still owe on open invoices (part payments, unpaid sales, PT
 * packages, shop orders). Pure rules; the server loads the open invoices and the page shows them.
 */

/** "Due soon" on the Pending payments page and the Desk card: due within this many days. */
export const DUE_SOON_DAYS = 7;

export const DUES_VIEWS = ["all", "overdue", "soon"] as const;
export type DuesView = (typeof DUES_VIEWS)[number];
export const DUES_VIEW_LABELS: Record<DuesView, string> = { all: "All", overdue: "Overdue", soon: "Not yet due" };

export const DUES_SORTS = { overdue: "Most overdue first", amount: "Biggest amount first", name: "Name (A–Z)" } as const;
export type DuesSort = keyof typeof DUES_SORTS;

/** One open invoice with the member it belongs to (phone already decrypted, or null). */
export type DueInvoiceRow = {
  id: string;
  number: number;
  description: string | null;
  totalMinor: number;
  amountPaidMinor: number;
  dueDate: DateString;
  memberId: string;
  memberName: string;
  memberNumber: number;
  phone: string | null;
  photoFileId?: string | null;
};

export type DueTone = "bad" | "warn" | "muted";

/** "15 days overdue", "Due today", "Due in 5 days". daysLate > 0 means overdue. */
export function dueLabel(dueDate: DateString, today: DateString): { text: string; tone: DueTone; daysLate: number } {
  const daysLate = diffDays(dueDate, today);
  if (daysLate > 0) return { text: `${daysLate} ${daysLate === 1 ? "day" : "days"} overdue`, tone: "bad", daysLate };
  if (daysLate === 0) return { text: "Due today", tone: "warn", daysLate };
  if (daysLate === -1) return { text: "Due tomorrow", tone: "warn", daysLate };
  return { text: `Due in ${-daysLate} days`, tone: -daysLate <= DUE_SOON_DAYS ? "warn" : "muted", daysLate };
}

export type DueInvoice = DueInvoiceRow & { pendingMinor: number; overdue: boolean };

export type DueMemberRow = {
  memberId: string;
  name: string;
  memberNumber: number;
  phone: string | null;
  photoFileId: string | null;
  /** Oldest due date first. */
  invoices: DueInvoice[];
  totalMinor: number;
  paidMinor: number;
  pendingMinor: number;
  overdueMinor: number;
  oldestDueDate: DateString;
  /** At least one invoice is past its due date. */
  overdue: boolean;
};

/** One row per member who still owes something, from their open invoices. */
export function groupDues(invoices: DueInvoiceRow[], today: DateString): DueMemberRow[] {
  const byMember = new Map<string, DueMemberRow>();
  const sorted = [...invoices].sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : a.number - b.number));
  for (const inv of sorted) {
    const pendingMinor = outstanding(inv);
    if (pendingMinor <= 0) continue;
    const overdue = inv.dueDate < today;
    let row = byMember.get(inv.memberId);
    if (!row) {
      row = {
        memberId: inv.memberId,
        name: inv.memberName,
        memberNumber: inv.memberNumber,
        phone: inv.phone,
        photoFileId: inv.photoFileId ?? null,
        invoices: [],
        totalMinor: 0,
        paidMinor: 0,
        pendingMinor: 0,
        overdueMinor: 0,
        oldestDueDate: inv.dueDate,
        overdue: false,
      };
      byMember.set(inv.memberId, row);
    }
    row.invoices.push({ ...inv, pendingMinor, overdue });
    row.totalMinor += inv.totalMinor;
    row.paidMinor += inv.amountPaidMinor;
    row.pendingMinor += pendingMinor;
    if (overdue) {
      row.overdueMinor += pendingMinor;
      row.overdue = true;
    }
  }
  return [...byMember.values()];
}

export type DuesTotals = { pendingMinor: number; overdueMinor: number; dueSoonMinor: number; members: number; overdueMembers: number; invoices: number };

/** The figures above the list and on the Desk card. Due soon: not overdue, due within DUE_SOON_DAYS. */
export function duesTotals(rows: DueMemberRow[], today: DateString): DuesTotals {
  const soonEnd = addDays(today, DUE_SOON_DAYS);
  const t: DuesTotals = { pendingMinor: 0, overdueMinor: 0, dueSoonMinor: 0, members: rows.length, overdueMembers: 0, invoices: 0 };
  for (const r of rows) {
    t.pendingMinor += r.pendingMinor;
    t.overdueMinor += r.overdueMinor;
    if (r.overdue) t.overdueMembers++;
    for (const i of r.invoices) {
      t.invoices++;
      if (!i.overdue && i.dueDate <= soonEnd) t.dueSoonMinor += i.pendingMinor;
    }
  }
  return t;
}

/**
 * A friendly WhatsApp reminder about money owed, and a wa.me link that opens it ready to send
 * (staff press send themselves; nothing goes out automatically). url is null without a usable phone.
 */
export function duesReminder(p: { name: string; phone: string | null; pendingMinor: number; currency: string; gymName: string }): { text: string; url: string | null } {
  const first = p.name.trim().split(/\s+/)[0] || p.name;
  const text = `Hi ${first}, this is ${p.gymName}. A payment of ${formatMoney(p.pendingMinor, p.currency)} is pending on your account. Please pay at the front desk or reply here if you have any questions. Thank you!`;
  const n = p.phone ? normalisePhone(p.phone) : null;
  return { text, url: n ? `https://wa.me/${n.slice(1)}?text=${encodeURIComponent(text)}` : null };
}

const digits = (s: string) => s.replace(/\D/g, "");

function matches(row: DueMemberRow, q: string): boolean {
  const needle = q.toLowerCase();
  if (row.name.toLowerCase().includes(needle)) return true;
  if (formatMemberNumber(row.memberNumber).toLowerCase() === needle) return true;
  // Phone digits only for a search without letters (INV-000012 is an invoice number, not a phone).
  const d = digits(q);
  if (!/[a-z]/i.test(q) && d.length >= 4 && row.phone && digits(row.phone).includes(d)) return true;
  return row.invoices.some((i) => formatInvoiceNumber(i.number).toLowerCase() === needle);
}

/** The list as the page shows it: one view, a search, one order. */
export function pickDues(rows: DueMemberRow[], opts: { view?: DuesView; sort?: DuesSort; q?: string }): DueMemberRow[] {
  const q = opts.q?.trim() ?? "";
  const picked = rows.filter((r) => (opts.view === "overdue" ? r.overdue : opts.view === "soon" ? !r.overdue : true) && (!q || matches(r, q)));
  const byName = (a: DueMemberRow, b: DueMemberRow) => a.name.localeCompare(b.name, "en");
  const sort = opts.sort ?? "overdue";
  return picked.sort((a, b) =>
    sort === "name"
      ? byName(a, b)
      : sort === "amount"
        ? b.pendingMinor - a.pendingMinor || byName(a, b)
        : a.oldestDueDate.localeCompare(b.oldestDueDate) || b.pendingMinor - a.pendingMinor || byName(a, b)
  );
}

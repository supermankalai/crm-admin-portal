import { describe, expect, it } from "vitest";
import { dueLabel, duesReminder, duesTotals, groupDues, pickDues, type DueInvoiceRow } from "@/domain/dues";

const TODAY = "2026-12-30";

function inv(p: Partial<DueInvoiceRow> & Pick<DueInvoiceRow, "id" | "memberId" | "totalMinor" | "amountPaidMinor" | "dueDate">): DueInvoiceRow {
  return { number: 1, description: null, memberName: p.memberId, memberNumber: 1, phone: null, ...p };
}

// The artifact's sample: 6 members, 7 invoices, today 30 Dec 2026.
const SAMPLE: DueInvoiceRow[] = [
  inv({ id: "i201", number: 201, memberId: "arjun", memberName: "Arjun Naidu", memberNumber: 104, phone: "+919003177812", totalMinor: 1_200_000, amountPaidMinor: 600_000, dueDate: "2026-12-15" }),
  inv({ id: "i188", number: 188, memberId: "sneha", memberName: "Sneha Iyer", memberNumber: 98, totalMinor: 250_000, amountPaidMinor: 0, dueDate: "2026-12-05" }),
  inv({ id: "i225", number: 225, memberId: "sneha", memberName: "Sneha Iyer", memberNumber: 98, totalMinor: 400_000, amountPaidMinor: 200_000, dueDate: "2027-01-06" }),
  inv({ id: "i212", number: 212, memberId: "rahul", memberName: "Rahul Kumar", memberNumber: 102, totalMinor: 550_000, amountPaidMinor: 300_000, dueDate: "2026-12-20" }),
  inv({ id: "i230", number: 230, memberId: "divya", memberName: "Divya N", memberNumber: 101, totalMinor: 85_000, amountPaidMinor: 0, dueDate: "2026-12-28" }),
  inv({ id: "i228", number: 228, memberId: "karthik", memberName: "Karthik S", memberNumber: 105, totalMinor: 250_000, amountPaidMinor: 0, dueDate: "2027-01-04" }),
  inv({ id: "i219", number: 219, memberId: "meena", memberName: "Meena Lakshmi", memberNumber: 103, totalMinor: 250_000, amountPaidMinor: 100_000, dueDate: "2027-01-02" }),
];

describe("dueLabel", () => {
  it("counts days overdue, with one day singular", () => {
    expect(dueLabel("2026-12-15", TODAY)).toEqual({ text: "15 days overdue", tone: "bad", daysLate: 15 });
    expect(dueLabel("2026-12-29", TODAY)).toEqual({ text: "1 day overdue", tone: "bad", daysLate: 1 });
  });
  it("says due today, tomorrow, or in N days", () => {
    expect(dueLabel(TODAY, TODAY)).toEqual({ text: "Due today", tone: "warn", daysLate: 0 });
    expect(dueLabel("2026-12-31", TODAY)).toEqual({ text: "Due tomorrow", tone: "warn", daysLate: -1 });
    expect(dueLabel("2027-01-04", TODAY)).toEqual({ text: "Due in 5 days", tone: "warn", daysLate: -5 });
  });
  it("is quiet when the due date is more than a week away", () => {
    expect(dueLabel("2027-01-20", TODAY)).toEqual({ text: "Due in 21 days", tone: "muted", daysLate: -21 });
  });
});

describe("groupDues", () => {
  const rows = groupDues(SAMPLE, TODAY);

  it("makes one row per member, adding up their open invoices", () => {
    expect(rows).toHaveLength(6);
    const sneha = rows.find((r) => r.memberId === "sneha")!;
    expect(sneha.totalMinor).toBe(650_000);
    expect(sneha.paidMinor).toBe(200_000);
    expect(sneha.pendingMinor).toBe(450_000);
    expect(sneha.overdueMinor).toBe(250_000);
    expect(sneha.invoices.map((i) => i.id)).toEqual(["i188", "i225"]);
  });

  it("dates a member by their oldest unpaid invoice; one overdue invoice makes them overdue", () => {
    const sneha = rows.find((r) => r.memberId === "sneha")!;
    expect(sneha.oldestDueDate).toBe("2026-12-05");
    expect(sneha.overdue).toBe(true);
    expect(rows.find((r) => r.memberId === "meena")!.overdue).toBe(false);
  });

  it("skips invoices with nothing left to pay", () => {
    const paid = inv({ id: "x", memberId: "zed", totalMinor: 100, amountPaidMinor: 100, dueDate: "2026-12-01" });
    expect(groupDues([paid], TODAY)).toEqual([]);
  });
});

describe("duesTotals", () => {
  it("adds up pending, overdue and due in the next 7 days", () => {
    expect(duesTotals(groupDues(SAMPLE, TODAY), TODAY)).toEqual({
      pendingMinor: 1_785_000,
      overdueMinor: 1_185_000,
      dueSoonMinor: 600_000,
      members: 6,
      overdueMembers: 4,
      invoices: 7,
    });
  });

  it("leaves out invoices due more than 7 days from now from the due-soon figure", () => {
    const later = inv({ id: "l", memberId: "late", totalMinor: 1_000, amountPaidMinor: 0, dueDate: "2027-01-07" });
    expect(duesTotals(groupDues([later], TODAY), TODAY).dueSoonMinor).toBe(0);
    const edge = inv({ id: "e", memberId: "edge", totalMinor: 1_000, amountPaidMinor: 0, dueDate: "2027-01-06" });
    expect(duesTotals(groupDues([edge], TODAY), TODAY).dueSoonMinor).toBe(1_000);
  });
});

describe("pickDues", () => {
  const rows = groupDues(SAMPLE, TODAY);
  const ids = (r: { memberId: string }[]) => r.map((x) => x.memberId);

  it("sorts the most overdue first by default", () => {
    expect(ids(pickDues(rows, {}))).toEqual(["sneha", "arjun", "rahul", "divya", "meena", "karthik"]);
  });

  it("sorts by biggest amount, then by name", () => {
    expect(ids(pickDues(rows, { sort: "amount" }))).toEqual(["arjun", "sneha", "karthik", "rahul", "meena", "divya"]);
    expect(ids(pickDues(rows, { sort: "name" }))).toEqual(["arjun", "divya", "karthik", "meena", "rahul", "sneha"]);
  });

  it("filters to overdue or not yet due", () => {
    expect(ids(pickDues(rows, { view: "overdue" }))).toEqual(["sneha", "arjun", "rahul", "divya"]);
    expect(ids(pickDues(rows, { view: "soon" }))).toEqual(["meena", "karthik"]);
  });

  it("searches name, member number, phone and invoice number", () => {
    expect(ids(pickDues(rows, { q: "sneha" }))).toEqual(["sneha"]);
    expect(ids(pickDues(rows, { q: "M-000104" }))).toEqual(["arjun"]);
    expect(ids(pickDues(rows, { q: "90031 77812" }))).toEqual(["arjun"]);
    expect(ids(pickDues(rows, { q: "INV-000212" }))).toEqual(["rahul"]);
    expect(ids(pickDues(rows, { q: "  " })).length).toBe(6);
  });

  it("doesn't match an invoice number against phone digits", () => {
    const zed = groupDues([inv({ id: "z", number: 9, memberId: "zed", memberName: "Zed", phone: "+919000012345", totalMinor: 1, amountPaidMinor: 0, dueDate: TODAY })], TODAY);
    expect(ids(pickDues(zed, { q: "INV-000012" }))).toEqual([]);
    expect(ids(pickDues(zed, { q: "000012" }))).toEqual(["zed"]);
  });
});

describe("duesReminder", () => {
  it("writes a polite reminder with the amount and opens WhatsApp on the member's number", () => {
    const r = duesReminder({ name: "Sneha Iyer", phone: "+91 95660 11223", pendingMinor: 450_000, currency: "INR", gymName: "Kalai Gym" });
    expect(r.text).toBe("Hi Sneha, this is Kalai Gym. A payment of ₹4,500.00 is pending on your account. Please pay at the front desk or reply here if you have any questions. Thank you!");
    expect(r.url).toBe(`https://wa.me/919566011223?text=${encodeURIComponent(r.text)}`);
  });

  it("has no link without a usable phone number", () => {
    expect(duesReminder({ name: "A", phone: null, pendingMinor: 1, currency: "INR", gymName: "G" }).url).toBeNull();
    expect(duesReminder({ name: "A", phone: "12", pendingMinor: 1, currency: "INR", gymName: "G" }).url).toBeNull();
  });
});

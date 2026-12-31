import { Linking } from "react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import DuesScreen from "@/app/(app)/members/dues";
import MemberProfile from "@/app/(app)/members/[memberId]";
import SellMembership from "@/app/(app)/members/sell";
import TransferMembership from "@/app/(app)/members/transfer";
import UpgradeMembership from "@/app/(app)/members/upgrade";
import { __resetMotionForTests } from "@/components/motion";
import { __resetSessionForTests, __setSessionForTests } from "@/lib/session";

const mockPush = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn(), dismissTo: jest.fn(), canGoBack: () => true, setParams: jest.fn() }),
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (fn: () => void) => fn(),
}));
jest.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: { children: unknown }) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("expo-image", () => ({ Image: () => null }));

const ALL = ["members.view", "members.create", "members.edit", "payments.view", "payments.record"];
const gym = (role: "OWNER" | "FRONT_DESK") => ({
  slug: "gym-a", name: "Iron Temple", brandColor: "#ea580c", logoUrl: null, timezone: "Asia/Kolkata", currency: "INR", role, permissions: ALL, shop: false, studio: false, followUps: false,
  access: { writable: true, reason: null, isTrial: false, endsAt: null },
});

type Reply = { status?: number; body: unknown };
let routes: Record<string, Reply> = {};
const sent: { key: string; url: string; body: unknown }[] = [];
function mockApi() {
  sent.length = 0;
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    const path = url.replace("https://api.test/api/mobile/v1", "").split("?")[0];
    const key = `${init?.method ?? "GET"} ${path}`;
    sent.push({ key, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const reply = routes[key] ?? { status: 404, body: { error: { code: "not_found", message: `no mock for ${key}` } } };
    const status = reply.status ?? 200;
    return { status, ok: status < 400, json: async () => reply.body };
  }) as unknown as typeof fetch;
}

async function show(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return await render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

const invoice = (id: string, pendingMinor: number, overdue: boolean) => ({ id, number: `INV-00000${id.slice(1)}`, description: "Monthly", dueDate: "2026-12-19", totalMinor: pendingMinor, amountPaidMinor: 0, pendingMinor, overdue });
const DUES = {
  currency: "INR",
  totals: { pendingMinor: 650000, overdueMinor: 250000, dueSoonMinor: 400000, members: 2, overdueMembers: 1 },
  counts: { all: 2, overdue: 1, soon: 1 },
  rows: [
    { memberId: "m1", name: "Divya Shankar", memberNumber: "M-000001", totalMinor: 250000, paidMinor: 0, pendingMinor: 250000, overdue: true, due: { text: "12 days overdue", tone: "bad" }, reminderUrl: "https://wa.me/919800000001?text=Hi", invoices: [invoice("i1", 250000, true)] },
    { memberId: "m2", name: "Karthik Rao", memberNumber: "M-000002", totalMinor: 400000, paidMinor: 0, pendingMinor: 400000, overdue: false, due: { text: "Due in 3 days", tone: "warn" }, reminderUrl: null, invoices: [invoice("i2", 250000, false), invoice("i3", 150000, false)] },
  ],
  canRecord: true,
};

const PLANS = (canExceedDiscount: boolean) => ({ currency: "INR", taxRateBps: 0, plans: [{ id: "p1", name: "Monthly", type: "MONTHLY", priceMinor: 250000, durationDays: 30, classCredits: null, maxDiscountPct: 10 }], canExceedDiscount });

const PROFILE = (flags: { canUpgrade: boolean; canTransfer: boolean }) => ({
  member: { id: "m1", memberNumber: "M-0042", name: "Kavya Raman", email: null, phone: null, address: null, emergencyContact: null, joinedAt: "2026-06-01T05:30:00.000Z" },
  status: "active",
  memberships: [
    { id: "ms2", planName: "Monthly", state: "active", startDate: "2026-12-27", endDate: "2027-01-25", classCreditsRemaining: null, endReason: null, ...flags },
    { id: "ms1", planName: "Starter", state: "expired", startDate: "2026-11-01", endDate: "2026-12-26", classCreditsRemaining: null, endReason: "UPGRADED", canUpgrade: false, canTransfer: false },
  ],
  visits: { last30Days: 12, total: 80 },
  recentCheckIns: [],
  payments: null,
  openInvoices: null,
  appAccount: null,
  currency: "INR",
  can: { recordPayment: true, sellMembership: true, inviteToApp: false },
});

const way = (w: string, creditMinor: number, startDate: string, endDate: string, problem: string | null = null) => ({ way: w, creditMinor, startDate, endDate, classCredits: null, problem });
const UPGRADE = (fullProblem: string | null) => ({
  currency: "INR",
  taxRateBps: 0,
  today: "2026-12-31",
  member: { id: "m1", name: "Biometric DF" },
  current: { id: "ms2", planName: "Monthly", paidMinor: 250000, startDate: "2026-12-27", endDate: "2027-01-19", paidDays: 24, daysLeft: 20 },
  ways: [
    { way: "UNUSED_DAYS", label: "Credit unused days", managersOnly: false },
    { way: "FROM_START", label: "Start from the first day", managersOnly: false },
    { way: "FULL", label: "Full credit, start today", managersOnly: true },
  ],
  defaultWay: "UNUSED_DAYS",
  plans: [
    {
      id: "p3",
      name: "Quarterly",
      priceMinor: 550000,
      durationDays: 90,
      maxDiscountPct: 10,
      ways: [way("UNUSED_DAYS", 208333, "2026-12-31", "2027-03-30"), way("FROM_START", 250000, "2026-12-27", "2027-03-26"), way("FULL", 250000, "2026-12-31", "2027-03-30", fullProblem)],
    },
  ],
  blocked: null,
  canExceedDiscount: fullProblem === null,
});

const TRANSFER = {
  currency: "INR",
  taxRateBps: 0,
  today: "2026-12-31",
  member: { id: "m1", name: "Kavya Raman" },
  current: { id: "ms2", planName: "Monthly", startDate: "2026-12-27", endDate: "2027-01-25", daysLeft: 26, classCredits: null },
  rules: { feeMinor: 50000, minDaysLeft: 5, maxTransfers: 1, transfersSoFar: 0 },
  blocked: null,
};

beforeEach(() => {
  mockPush.mockClear();
  mockParams = {};
  __resetMotionForTests();
  __resetSessionForTests();
  __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Meena" }, gym: gym("OWNER") });
  routes = {};
  mockApi();
});
afterEach(() => jest.restoreAllMocks());

describe("pending payments", () => {
  it("lists who owes money with the total, reminds on WhatsApp and collects", async () => {
    routes["GET /staff/dues"] = { body: DUES };
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
    await show(<DuesScreen />);
    expect(await screen.findByText("₹6,500")).toBeTruthy();
    expect(screen.getByText("Divya Shankar")).toBeTruthy();
    expect(screen.getByText("12 days overdue")).toBeTruthy();
    expect(sent[0].url).toContain("view=all");

    // Only the member with a phone gets a Remind button.
    const remind = screen.getAllByLabelText("Remind");
    expect(remind).toHaveLength(1);
    await fireEvent.press(remind[0]);
    expect(open).toHaveBeenCalledWith("https://wa.me/919800000001?text=Hi");

    // One invoice: Collect goes straight to recording it.
    await fireEvent.press(screen.getAllByLabelText("Collect")[0]);
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/members/pay", params: { memberId: "m1", invoiceId: "i1", number: "INV-000001", due: "250000", currency: "INR" } });
  });

  it("two invoices: shows each to collect; the filter asks the server for that view", async () => {
    routes["GET /staff/dues"] = { body: DUES };
    await show(<DuesScreen />);
    await fireEvent.press(await screen.findByText("Show invoices"));
    await fireEvent.press(screen.getByText("INV-000003 · ₹1,500 due"));
    expect(mockPush).toHaveBeenCalledWith(expect.objectContaining({ params: expect.objectContaining({ invoiceId: "i3", due: "150000" }) }));

    await fireEvent.press(screen.getByLabelText("Overdue 1"));
    await waitFor(() => expect(sent.some((s) => s.url.includes("view=overdue"))).toBe(true));
  });
});

describe("sell with a discount", () => {
  it("front desk above the plan's limit: told why and can't sell", async () => {
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Desk" }, gym: gym("FRONT_DESK") });
    mockParams = { memberId: "m1" };
    routes["GET /staff/plans"] = { body: PLANS(false) };
    routes["GET /staff/members/m1"] = { body: PROFILE({ canUpgrade: false, canTransfer: false }) };
    await show(<SellMembership />);
    expect(await screen.findByText("Monthly allows up to 10% (₹250) off.")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Discount (INR, optional)"), "300");
    expect(await screen.findByText("More than Monthly's limit of 10% (₹250). Lower it, or ask an owner or manager to do this sale.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Sell for/ })).toBeDisabled();
  });

  it("owner above the limit: warned, the price drops, and the discount is sent", async () => {
    mockParams = { memberId: "m1" };
    routes["GET /staff/plans"] = { body: PLANS(true) };
    routes["GET /staff/members/m1"] = { body: PROFILE({ canUpgrade: false, canTransfer: false }) };
    routes["POST /staff/memberships/sell"] = { status: 201, body: { membershipId: "ms9", invoiceId: "i9", invoiceNumber: "INV-000009", totalMinor: 220000, paidMinor: 220000, startDate: "2027-01-26", endDate: "2027-02-24" } };
    await show(<SellMembership />);
    await fireEvent.changeText(await screen.findByLabelText("Discount (INR, optional)"), "300");
    expect(await screen.findAllByText("Above Monthly's limit of 10% (₹250). You can still give it; the invoice is marked “Above limit”.")).not.toHaveLength(0);
    const sell = screen.getByRole("button", { name: "Sell for ₹2,200.00" });
    await fireEvent.press(sell);
    await waitFor(() => expect(sent.find((s) => s.key === "POST /staff/memberships/sell")?.body).toMatchObject({ discount: "300", planId: "p1" }));
  });
});

describe("member page", () => {
  it("shows Upgrade and Transfer only when allowed, and an upgraded plan as Upgraded", async () => {
    mockParams = { memberId: "m1" };
    routes["GET /staff/members/m1"] = { body: PROFILE({ canUpgrade: true, canTransfer: false }) };
    await show(<MemberProfile />);
    await fireEvent.press(await screen.findByLabelText("Upgrade"));
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/members/upgrade", params: { membershipId: "ms2", memberId: "m1" } });
    expect(screen.queryByLabelText("Transfer")).toBeNull();
    expect(screen.getByText("Upgraded")).toBeTruthy();
    expect(screen.queryByText("Expired")).toBeNull();
  });
});

describe("upgrade", () => {
  it("each way shows its sum behind ⓘ, and the chosen way is sent", async () => {
    mockParams = { membershipId: "ms2", memberId: "m1" };
    routes["GET /staff/memberships/ms2/upgrade"] = { body: UPGRADE(null) };
    routes["POST /staff/memberships/upgrade"] = { status: 201, body: { membershipId: "ms3", invoiceId: "i5", invoiceNumber: "INV-000005", totalMinor: 300000, paidMinor: 300000, startDate: "2026-12-27", endDate: "2027-03-26", creditMinor: 250000 } };
    await show(<UpgradeMembership />);
    expect(await screen.findByText("Upgrade and take ₹3,416.67")).toBeTruthy();

    await fireEvent.press(screen.getByLabelText("How Credit unused days is worked out"));
    expect(screen.getByText("₹2,500 × 20 ÷ 24 = ₹2,083.33")).toBeTruthy();

    await fireEvent.press(screen.getByRole("radio", { name: /Start from the first day/ }));
    const go = screen.getByRole("button", { name: "Upgrade and take ₹3,000" });
    await fireEvent.press(go);
    await waitFor(() => expect(sent.find((s) => s.key === "POST /staff/memberships/upgrade")?.body).toMatchObject({ membershipId: "ms2", planId: "p3", credit: "FROM_START", payNow: "full" }));
    expect(await screen.findByText(/Upgraded\. Quarterly from/)).toBeTruthy();
  });

  it("front desk can't pick full credit: the reason shows and the way is disabled", async () => {
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Desk" }, gym: gym("FRONT_DESK") });
    mockParams = { membershipId: "ms2", memberId: "m1" };
    routes["GET /staff/memberships/ms2/upgrade"] = { body: UPGRADE("Only an owner or manager can give full credit.") };
    await show(<UpgradeMembership />);
    const full = await screen.findByRole("radio", { name: /Full credit, start today/ });
    expect(full).toBeDisabled();
    expect(screen.getByText("Only an owner or manager can give full credit.")).toBeTruthy();
  });
});

describe("transfer", () => {
  it("needs both to agree, then hands the days to the member picked", async () => {
    mockParams = { membershipId: "ms2", memberId: "m1" };
    routes["GET /staff/memberships/ms2/transfer"] = { body: TRANSFER };
    routes["GET /staff/members"] = { body: { items: [{ id: "m1", memberNumber: "M-0042", name: "Kavya Raman", phone: null, status: "active", planName: "Monthly", endDate: "2027-01-25", lastVisit: null }, { id: "m7", memberNumber: "M-0077", name: "Ravi Kumar", phone: null, status: "none", planName: null, endDate: null, lastVisit: null }], nextCursor: null, total: 2 } };
    routes["POST /staff/memberships/transfer"] = { status: 201, body: { receiverId: "m7", receiverName: "Ravi Kumar", daysLeft: 26, endDate: "2027-01-25", fee: { invoiceNumber: "INV-000010", totalMinor: 50000, paidMinor: 50000 } } };
    await show(<TransferMembership />);
    const go = await screen.findByRole("button", { name: "Transfer and take ₹500" });
    expect(go).toBeDisabled();

    await fireEvent.changeText(screen.getByLabelText("Search members"), "Ra");
    // The giver never shows as someone to transfer to.
    await fireEvent.press(await screen.findByText("Ravi Kumar"));
    expect(screen.queryByText("Kavya Raman")).toBeNull();
    await fireEvent.press(screen.getByRole("checkbox", { name: /both agree/ }));
    await fireEvent.press(go);
    await waitFor(() => expect(sent.find((s) => s.key === "POST /staff/memberships/transfer")?.body).toMatchObject({ membershipId: "ms2", to: { kind: "member", memberId: "m7" }, feePaidBy: "giver", payNow: "full", agreed: true }));
    expect(await screen.findByText(/Ravi Kumar now has 26 days of Monthly/)).toBeTruthy();
  });
});

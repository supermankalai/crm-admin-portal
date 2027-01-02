import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import ExtendMembership from "@/app/(app)/members/extend";
import MemberProfile from "@/app/(app)/members/[memberId]";
import SellMembership from "@/app/(app)/members/sell";
import { __resetMotionForTests } from "@/components/motion";
import { extraSummary, NO_EXTRA } from "@/lib/extra-time";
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


/** Offers and custom extra time when selling, and Extend: same rules as the web. */

const offer = (id: string, name: string, extraCount: number, extraUnit: "DAYS" | "WEEKS" | "MONTHS", extraPriceMinor: number, audiences: string[]) => ({ id, planId: "p1", name, extraCount, extraUnit, extraPriceMinor, audiences, endsOn: null });
const PLANS = (canExceedDiscount: boolean, audience: "NEW_MEMBERS" | "RENEWALS" | null, extendMinMonthMinor = 80000) => ({
  currency: "INR",
  taxRateBps: 0,
  plans: [{ id: "p1", name: "Monthly", type: "MONTHLY", priceMinor: 250000, durationDays: 30, classCredits: null, maxDiscountPct: 10, allowCustomExtend: true, extendMinMonthMinor }],
  canExceedDiscount,
  offers: [offer("o1", "Pay a little more", 1, "MONTHS", 50000, ["NEW_MEMBERS", "RENEWALS"]), offer("o2", "Join bonus", 15, "DAYS", 0, ["NEW_MEMBERS"])],
  audience,
});

const PROFILE = (canExtend: boolean) => ({
  member: { id: "m1", memberNumber: "M-0042", name: "Kavya Raman", email: null, phone: null, address: null, emergencyContact: null, joinedAt: "2026-06-01T05:30:00.000Z" },
  status: "active",
  memberships: [{ id: "ms2", planName: "Monthly", state: "active", startDate: "2026-12-27", endDate: "2027-01-25", classCreditsRemaining: null, endReason: null, canUpgrade: false, canTransfer: false, bonusDays: 0, canExtend }],
  visits: { last30Days: 12, total: 80 },
  recentCheckIns: [],
  payments: null,
  openInvoices: null,
  appAccount: null,
  currency: "INR",
  can: { recordPayment: true, sellMembership: true, inviteToApp: false },
});

const EXTEND = (canGoBelowMinimum: boolean) => ({
  currency: "INR",
  taxRateBps: 1800,
  today: "2027-01-01",
  member: { id: "m1", name: "Kavya Raman" },
  membership: { id: "ms2", planName: "Monthly", startDate: "2026-12-27", endDate: "2027-01-25", state: "active", bonusDays: 0 },
  plan: { priceMinor: 250000, durationDays: 30, allowCustomExtend: true, extendMinMonthMinor: 80000 },
  offers: [{ id: "o3", name: "Extend a week", extraCount: 1, extraUnit: "WEEKS", extraPriceMinor: 20000, endsOn: null }],
  canGoBelowMinimum,
  blocked: null,
});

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

describe("extra time sums", () => {
  const plan = { name: "Monthly", priceMinor: 250000, durationDays: 30, allowCustomExtend: true, extendMinMonthMinor: 80000 };
  const money = (m: number) => `₹${m / 100}`;
  it("an offer adds calendar months and its price", () => {
    const s = extraSummary({ ...NO_EXTRA, offer: "o1" }, PLANS(true, null).offers, plan, "2027-01-30", false, money);
    expect(s).toMatchObject({ days: 29, priceMinor: 50000, newEnd: "2027-02-28", problem: null, label: "+1 month (Pay a little more)" });
  });
  it("custom below the lowest price: front desk can't, an owner needs a reason", () => {
    const free = { ...NO_EXTRA, offer: "custom", extraCount: "1", extraUnit: "MONTHS" as const, extraPrice: "0" };
    expect(extraSummary(free, [], plan, "2027-03-31", false, money).problem).toBe("The lowest price for this is ₹800. Raise it, or ask an owner or manager.");
    expect(extraSummary(free, [], plan, "2027-03-31", true, money).problem).toBe("Give a reason for going below the lowest price.");
    expect(extraSummary({ ...free, extraReason: "Gym closed" }, [], plan, "2027-03-31", true, money).problem).toBeNull();
  });
});

describe("sell with extra time", () => {
  it("shows only the offers a renewal can get, and sends the one picked", async () => {
    mockParams = { memberId: "m1" };
    routes["GET /staff/plans"] = { body: PLANS(false, "RENEWALS") };
    routes["GET /staff/members/m1"] = { body: PROFILE(false) };
    routes["POST /staff/memberships/sell"] = { status: 201, body: { membershipId: "ms9", invoiceId: "i9", invoiceNumber: "INV-000009", totalMinor: 300000, paidMinor: 300000, startDate: "2027-01-26", endDate: "2027-03-24", bonusDays: 28 } };
    await show(<SellMembership />);
    expect(await screen.findByText("Offers for members renewing.")).toBeTruthy();
    expect(sent.find((s) => s.key === "GET /staff/plans")?.url).toContain("memberId=m1");
    expect(screen.queryByText(/Join bonus/)).toBeNull();
    await fireEvent.press(screen.getByRole("radio", { name: /\+1 month, \+ ₹500/ }));
    expect(screen.getByText(/now ends 24 Mar 2027/)).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Sell for ₹3,000.00" }));
    await waitFor(() => expect(sent.find((s) => s.key === "POST /staff/memberships/sell")?.body).toMatchObject({ planId: "p1", offer: "o1" }));
    expect(await screen.findByText(/28 extra days/)).toBeTruthy();
  });

  it("front desk: free custom time below the lowest price can't be sold", async () => {
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Desk" }, gym: gym("FRONT_DESK") });
    mockParams = { memberId: "m1" };
    routes["GET /staff/plans"] = { body: PLANS(false, "NEW_MEMBERS") };
    routes["GET /staff/members/m1"] = { body: PROFILE(false) };
    await show(<SellMembership />);
    await fireEvent.press(await screen.findByRole("radio", { name: /Custom extra time/ }));
    // The plan ends 24 Feb; a month more is 28 days at ₹800 a month, per day.
    expect(await screen.findByText("The lowest price for this is ₹746.67. Raise it, or ask an owner or manager.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Sell for/ })).toBeDisabled();
  });

  it("front desk: no custom time at all until the plan has a lowest price", async () => {
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Desk" }, gym: gym("FRONT_DESK") });
    mockParams = { memberId: "m1" };
    routes["GET /staff/plans"] = { body: PLANS(false, "NEW_MEMBERS", 0) };
    routes["GET /staff/members/m1"] = { body: PROFILE(false) };
    await show(<SellMembership />);
    await fireEvent.press(await screen.findByRole("radio", { name: /Custom extra time/ }));
    expect(await screen.findByText(/needs a lowest price on this plan first/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Sell for/ })).toBeDisabled();
  });
});

describe("extend", () => {
  it("the member page opens it; the offer's price with tax is taken and sent", async () => {
    mockParams = { memberId: "m1" };
    routes["GET /staff/members/m1"] = { body: PROFILE(true) };
    await show(<MemberProfile />);
    await fireEvent.press(await screen.findByLabelText("Extend"));
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/members/extend", params: { membershipId: "ms2", memberId: "m1" } });
  });

  it("extends with the offer and shows the new last day", async () => {
    mockParams = { membershipId: "ms2", memberId: "m1" };
    routes["GET /staff/memberships/ms2/extend"] = { body: EXTEND(true) };
    routes["POST /staff/memberships/extend"] = { status: 201, body: { membershipId: "ms2", days: 7, endDate: "2027-02-01", invoiceId: "i7", totalMinor: 23600, paidMinor: 23600 } };
    await show(<ExtendMembership />);
    expect(await screen.findByText(/New last day 1 Feb 2027/)).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Extend for ₹236" }));
    await waitFor(() => expect(sent.find((s) => s.key === "POST /staff/memberships/extend")?.body).toMatchObject({ membershipId: "ms2", offer: "o3", payNow: "full" }));
    expect(await screen.findByText(/Extended\. 7 more days/)).toBeTruthy();
  });

  it("a blocked membership says why", async () => {
    mockParams = { membershipId: "ms2", memberId: "m1" };
    routes["GET /staff/memberships/ms2/extend"] = { body: { ...EXTEND(false), blocked: "Only a current, frozen or upcoming membership can be extended." } };
    await show(<ExtendMembership />);
    expect(await screen.findByText("Only a current, frozen or upcoming membership can be extended.")).toBeTruthy();
  });
});

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import DashboardTab from "@/app/(app)/dashboard";
import AddExpenseScreen from "@/app/(app)/more/expenses/add";
import ExpensesScreen from "@/app/(app)/more/expenses";
import MoreMenu from "@/app/(app)/more/index";
import { __resetMotionForTests } from "@/components/motion";
import { __resetSessionForTests, __setSessionForTests } from "@/lib/session";

const mockPush = jest.fn();
const mockReplace = jest.fn();
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: jest.fn(), dismissTo: jest.fn(), canGoBack: () => true, setParams: jest.fn() }),
  useLocalSearchParams: () => ({}),
  useFocusEffect: (fn: () => void) => fn(),
}));
jest.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: { children: unknown }) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("expo-image-picker", () => ({
  requestCameraPermissionsAsync: jest.fn(async () => ({ granted: true })),
  requestMediaLibraryPermissionsAsync: jest.fn(async () => ({ granted: true })),
  launchCameraAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: "file:///bill.jpg" }] })),
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: "file:///bill.jpg" }] })),
}));

const OWNER_PERMS = ["members.view", "payments.view", "dashboard.financials", "expenses.add", "expenses.manage", "expenses.admin"];
const DESK_PERMS = ["members.view", "payments.view", "checkin.perform", "expenses.add"];
const gymFor = (role: "OWNER" | "FRONT_DESK", permissions: string[]) => ({
  slug: "gym-a", name: "Iron Temple", brandColor: "#ea580c", logoUrl: null, timezone: "Asia/Kolkata", currency: "INR", role, permissions, shop: false, studio: false, followUps: false,
  access: { writable: true, reason: null, isTrial: false, endsAt: null },
});

type Reply = { status?: number; body: unknown };
let routes: Record<string, Reply> = {};
const sent: { key: string; body: unknown }[] = [];
function mockApi() {
  sent.length = 0;
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    const path = url.replace("https://api.test/api/mobile/v1", "").split("?")[0];
    const key = `${init?.method ?? "GET"} ${path}`;
    sent.push({ key, body: typeof init?.body === "string" ? JSON.parse(init.body) : init?.body });
    const reply = routes[key] ?? { status: 404, body: { error: { code: "not_found", message: `no mock for ${key}` } } };
    const status = reply.status ?? 200;
    return { status, ok: status < 400, json: async () => reply.body };
  }) as unknown as typeof fetch;
}

async function show(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return await render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}
const called = (key: string) => sent.filter((s) => s.key === key);

const DASHBOARD = { today: "2027-01-02", checkInsToday: 40, activeMembers: 140, newThisMonth: 6, currency: "INR", revenue: null, expiring: [], overdue: null, todaysClasses: [] };
const figures = (month: string, collected: number, spent: number) => ({ month, collectedMinor: collected, runningMinor: spent, bigMinor: 0, spentMinor: spent, profitMinor: collected - spent });
const PROFIT = {
  today: "2027-01-02",
  currency: "INR",
  previous: figures("2026-12", 3_20_000_00, 2_33_449_00),
  current: figures("2027-01", 24_000_00, 31_500_00),
  billsDue: [{ id: "b1", name: "Rent", dueOn: "2027-01-05", leftMinor: 60_000_00 }],
  latest: [{ id: "e1", title: "Treadmill belt", category: "Repairs", spentOn: "2027-01-02", amountMinor: 3_500_00, method: "UPI", by: "Divya" }],
  pendingApprovals: 2,
};
const FORM = {
  today: "2027-01-02", currency: "INR", canManage: false,
  categories: [{ id: "c-rep", name: "Repairs", countsAs: "RUNNING" }, { id: "c-eb", name: "Electricity", countsAs: "RUNNING" }],
  vendors: [], locations: [], deskLimitMinor: 2_000_00, receiptRequired: true,
};
const row = (id: string, status: "APPROVED" | "PENDING" | "DECLINED", amountMinor: number, title: string, declineReason: string | null = null) => ({
  id, spentOn: "2027-01-02", title, amountMinor, method: "CASH", status, declineReason, category: { id: "c-rep", name: "Repairs" }, vendor: null, addedBy: "Divya", receipt: null, fromBill: false,
});

beforeEach(() => {
  mockPush.mockClear();
  mockReplace.mockClear();
  __resetMotionForTests();
  __resetSessionForTests();
  routes = {};
  mockApi();
});
afterEach(() => jest.restoreAllMocks());

describe("profit card on the owner's Home", () => {
  it("shows the month so far and last month's profit, and opens Expenses", async () => {
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Kalai" }, gym: gymFor("OWNER", OWNER_PERMS) });
    routes = { "GET /staff/dashboard": { body: DASHBOARD }, "GET /staff/profit": { body: PROFIT } };
    await show(<DashboardTab />);
    expect(await screen.findByText("January so far")).toBeTruthy();
    expect(screen.getByText("-₹7,500")).toBeTruthy();
    expect(screen.getByText("December profit ₹86,551")).toBeTruthy();
    expect(screen.getByText("2 waiting for you")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: /Profit/ }));
    expect(mockPush).toHaveBeenCalledWith("/more/expenses", { withAnchor: true });
  });

  it("isn't fetched for the front desk", async () => {
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Divya" }, gym: gymFor("FRONT_DESK", DESK_PERMS) });
    routes = { "GET /staff/dashboard": { body: DASHBOARD } };
    await show(<DashboardTab />);
    expect(await screen.findByText("Check-ins today")).toBeTruthy();
    expect(called("GET /staff/profit")).toHaveLength(0);
    expect(screen.queryByText("January so far")).toBeNull();
  });
});

describe("Add expense", () => {
  beforeEach(() => {
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Divya" }, gym: gymFor("FRONT_DESK", DESK_PERMS) });
  });

  it("asks front desk to send a big one for approval, and needs the bill photo over ₹500", async () => {
    routes = { "GET /staff/expenses/form": { body: FORM } };
    await show(<AddExpenseScreen />);
    await fireEvent.changeText(await screen.findByLabelText("Amount (₹)"), "3500");
    await fireEvent.press(screen.getByRole("radio", { name: "Repairs" }));
    expect(screen.getByText(/the owner approves first/)).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Send for approval" }));
    expect(await screen.findByText(/Add a photo of the bill/)).toBeTruthy();
    expect(called("POST /staff/expenses")).toHaveLength(0);
  });

  it("saves a small one and goes to the list", async () => {
    routes = { "GET /staff/expenses/form": { body: FORM }, "POST /staff/expenses": { status: 201, body: { expenseId: "e9", status: "APPROVED" } } };
    await show(<AddExpenseScreen />);
    await fireEvent.changeText(await screen.findByLabelText("Amount (₹)"), "450");
    await fireEvent.press(screen.getByRole("radio", { name: "Electricity" }));
    await fireEvent.press(screen.getByRole("radio", { name: "Cash" }));
    await fireEvent.press(screen.getByRole("button", { name: "Save expense" }));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/more/expenses"));
    expect(called("POST /staff/expenses")[0].body).toMatchObject({ amount: "450", categoryId: "c-eb", method: "CASH", spentOn: "2027-01-02", receiptComing: false });
  });

  it("shows the repeat warning and saves once told it's a different bill", async () => {
    routes = {
      "GET /staff/expenses/form": { body: FORM },
      "POST /staff/expenses": { status: 422, body: { error: { code: "validation", message: "Check the details", fieldErrors: { allowRepeat: ["Looks like one already saved today"] } } } },
    };
    await show(<AddExpenseScreen />);
    await fireEvent.changeText(await screen.findByLabelText("Amount (₹)"), "450");
    await fireEvent.press(screen.getByRole("radio", { name: "Electricity" }));
    await fireEvent.press(screen.getByRole("button", { name: "Save expense" }));
    expect(await screen.findByText("Looks like one already saved today")).toBeTruthy();
    routes["POST /staff/expenses"] = { status: 201, body: { expenseId: "e9", status: "APPROVED" } };
    await fireEvent.press(screen.getByRole("radio", { name: "It's a different bill" }));
    await fireEvent.press(screen.getByRole("button", { name: "Save expense" }));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/more/expenses"));
    expect(called("POST /staff/expenses")[1].body).toMatchObject({ allowRepeat: true });
  });
});

describe("Expenses list", () => {
  it("lets the owner approve, and decline only with a reason", async () => {
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Kalai" }, gym: gymFor("OWNER", OWNER_PERMS) });
    const list = {
      month: "2027-01", today: "2027-01-02", currency: "INR", canManage: true, canApprove: true,
      rows: [row("e1", "APPROVED", 60_000_00, "Rent")], approvedTotalMinor: 60_000_00, approvedCount: 1,
      pending: [row("p1", "PENDING", 3_500_00, "Treadmill belt"), row("p2", "PENDING", 2_400_00, "Mop and buckets")],
      summary: { spentMinor: 60_000_00, previousMinor: 2_33_449_00, budgetMinor: 0, budgetSpentMinor: 0, billsDue: { count: 0, totalMinor: 0, next: null } },
    };
    routes = { "GET /staff/expenses": { body: list }, "POST /staff/expenses/p1/approve": { body: { ok: true } }, "POST /staff/expenses/p2/decline": { body: { ok: true } } };
    await show(<ExpensesScreen />);
    expect(await screen.findByText("Waiting for you (2)")).toBeTruthy();
    expect(screen.getByText("Rent")).toBeTruthy();
    await fireEvent.press(screen.getAllByRole("button", { name: "Approve" })[0]);
    await waitFor(() => expect(called("POST /staff/expenses/p1/approve")).toHaveLength(1));

    await fireEvent.press(screen.getAllByRole("button", { name: "Decline" })[1]);
    const confirm = screen.getAllByRole("button", { name: "Decline" }).at(-1)!;
    expect(confirm.props.accessibilityState.disabled).toBe(true);
    await fireEvent.changeText(screen.getByLabelText("Why are you declining it?"), "Not a gym expense");
    await fireEvent.press(screen.getAllByRole("button", { name: "Decline" }).at(-1)!);
    await waitFor(() => expect(called("POST /staff/expenses/p2/decline")[0]?.body).toEqual({ reason: "Not a gym expense" }));
  });

  it("shows the front desk what the owner declined, with the reason", async () => {
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Divya" }, gym: gymFor("FRONT_DESK", DESK_PERMS) });
    routes = {
      "GET /staff/expenses": {
        body: { month: "2027-01", today: "2027-01-02", currency: "INR", canManage: false, canApprove: false, rows: [row("d1", "DECLINED", 2_400_00, "Mop", "Buy from the usual shop")], approvedTotalMinor: 0, approvedCount: 0, pending: [], summary: null },
      },
    };
    await show(<ExpensesScreen />);
    expect(await screen.findByText("Owner: Buy from the usual shop")).toBeTruthy();
    expect(screen.getByText("No expenses this month")).toBeTruthy();
  });
});

describe("More menu", () => {
  it("has Expenses for staff who may add them", async () => {
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Divya" }, gym: gymFor("FRONT_DESK", DESK_PERMS) });
    await show(<MoreMenu />);
    await fireEvent.press(await screen.findByRole("button", { name: /^Expenses/ }));
    expect(mockPush).toHaveBeenCalledWith("/more/expenses");
  });
});

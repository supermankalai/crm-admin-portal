import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import DashboardTab from "@/app/(app)/dashboard";
import CheckInsScreen from "@/app/(app)/members/check-ins";
import { __resetMotionForTests } from "@/components/motion";
import { dayTitle, hourOf } from "@/lib/door";
import { __resetSessionForTests, __setSessionForTests } from "@/lib/session";

const mockPush = jest.fn();
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn(), dismissTo: jest.fn(), canGoBack: () => true, setParams: jest.fn() }),
  useLocalSearchParams: () => ({}),
  useFocusEffect: (fn: () => void) => fn(),
}));
jest.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: { children: unknown }) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("expo-image", () => ({ Image: () => null }));

const gym = {
  slug: "gym-a", name: "Iron Temple", brandColor: "#ea580c", logoUrl: null, timezone: "Asia/Kolkata", currency: "INR", role: "FRONT_DESK" as const, permissions: ["members.view", "payments.view", "checkin.perform"], shop: false, studio: false, followUps: false,
  access: { writable: true, reason: null, isTrial: false, endsAt: null },
};

type Reply = { status?: number; body: unknown };
let routes: Record<string, Reply> = {};
const sent: string[] = [];
function mockApi() {
  sent.length = 0;
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    const path = url.replace("https://api.test/api/mobile/v1", "").split("?")[0];
    const key = `${init?.method ?? "GET"} ${path}`;
    sent.push(url);
    const reply = routes[key] ?? { status: 404, body: { error: { code: "not_found", message: `no mock for ${key}` } } };
    const status = reply.status ?? 200;
    return { status, ok: status < 400, json: async () => reply.body };
  }) as unknown as typeof fetch;
}

async function show(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return await render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

const DASHBOARD = { today: "2027-01-01", checkInsToday: 86, activeMembers: 140, newThisMonth: 6, currency: "INR", revenue: null, expiring: [], overdue: null, todaysClasses: [] };
const arrival = (memberId: string, name: string, at: string, text: string, tone: "warn" | "muted") => ({ memberId, name, at, note: { text, tone } });

const item = (id: string, at: string, name: string, allowed: boolean, result: string, note: string) => ({
  id, at, allowed, result, how: "Fingerprint", location: "Main", member: { id: `m-${id}`, name }, note: { text: note, tone: allowed ? "muted" : "warn" },
});
const LOG = (date: string, items: ReturnType<typeof item>[], nextCursor: string | null = null) => ({ date, today: "2027-01-01", summary: { visits: 86, allowed: 82, denied: 4 }, items, nextCursor });

beforeEach(() => {
  mockPush.mockClear();
  __resetMotionForTests();
  __resetSessionForTests();
  __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Divya" }, gym });
  routes = {};
  mockApi();
});
afterEach(() => jest.restoreAllMocks());

describe("door log helpers", () => {
  it("names the day and the hour", () => {
    expect(dayTitle("2027-01-01", "2027-01-01")).toMatch(/^Today, Fri 1 Jan$/);
    expect(dayTitle("2026-12-31", "2027-01-01")).toMatch(/^Yesterday, Thu 31 Dec$/);
    expect(dayTitle("2026-12-30", "2027-01-01")).toBe("Wed 30 Dec");
    expect(hourOf("2027-01-01T13:42:00.000Z", "Asia/Kolkata")).toBe("7 PM");
  });
});

describe("At the door on the Dashboard", () => {
  // As in the follow-ups tests: a fixed clock, with real timers for React Query and animations.
  beforeEach(() => {
    jest.useFakeTimers({ now: new Date("2027-01-01T14:30:00.000Z"), doNotFake: ["nextTick", "setImmediate", "clearImmediate", "setInterval", "clearInterval", "setTimeout", "clearTimeout", "queueMicrotask", "hrtime", "performance", "requestAnimationFrame", "cancelAnimationFrame", "requestIdleCallback", "cancelIdleCallback"] });
  });
  afterEach(() => jest.useRealTimers());

  it("lists today's latest arrivals with what to say, and See all opens Check-ins", async () => {
    routes["GET /staff/dashboard"] = {
      body: { ...DASHBOARD, atTheDoor: [arrival("m1", "Karthik S", "2027-01-01T14:12:00.000Z", "Ends in 2 days", "warn"), arrival("m2", "Priya R", "2027-01-01T14:08:00.000Z", "96 days left", "muted")] },
    };
    await show(<DashboardTab />);
    expect(await screen.findByText("At the door")).toBeTruthy();
    expect(screen.getByText("Karthik S")).toBeTruthy();
    expect(screen.getByText("Ends in 2 days")).toBeTruthy();
    expect(screen.getByText("7:42 pm")).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByLabelText(/^Karthik S, checked in at/));
    });
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/members/[memberId]", params: { memberId: "m1" } });
    fireEvent.press(screen.getByText("See all"));
    expect(mockPush).toHaveBeenCalledWith("/members/check-ins");
  });

  it("is left out for staff who can't see it (and for older servers)", async () => {
    routes["GET /staff/dashboard"] = { body: { ...DASHBOARD, atTheDoor: null } };
    await show(<DashboardTab />);
    expect(await screen.findByText("Today's classes")).toBeTruthy();
    expect(screen.queryByText("At the door")).toBeNull();
  });
});

describe("Check-ins screen", () => {
  it("shows the day, its totals, each check-in grouped by hour, and opens a member", async () => {
    routes["GET /staff/check-ins"] = {
      body: LOG("2027-01-01", [item("c1", "2027-01-01T14:12:00.000Z", "Karthik S", true, "Let in", "Ends in 2 days"), item("c2", "2027-01-01T14:01:00.000Z", "Vignesh M", false, "Expired", "Ended 28 Dec"), item("c3", "2027-01-01T13:22:00.000Z", "Sneha N", true, "Let in", "24 days left")]),
    };
    await show(<CheckInsScreen />);
    expect(await screen.findByText(/^Today, Fri 1 Jan$/)).toBeTruthy();
    expect(screen.getByText("86 visits · 4 turned away")).toBeTruthy();
    expect(screen.getByText("Turned away 4")).toBeTruthy();
    expect(screen.getByText("7 PM")).toBeTruthy();
    expect(screen.getByText("6 PM")).toBeTruthy();
    expect(screen.getByText("Expired")).toBeTruthy();
    fireEvent.press(screen.getByLabelText(/^Vignesh M, Expired/));
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/members/[memberId]", params: { memberId: "m-c2" } });
  });

  it("asks the server for the turned-away and for the day before; can't go past today", async () => {
    routes["GET /staff/check-ins"] = { body: LOG("2027-01-01", [item("c1", "2027-01-01T14:12:00.000Z", "Karthik S", true, "Let in", "Ends in 2 days")]) };
    await show(<CheckInsScreen />);
    await screen.findByText("Karthik S");
    expect(screen.getByLabelText("Later day").props.accessibilityState).toMatchObject({ disabled: true });
    fireEvent.press(screen.getByText("Turned away 4"));
    await waitFor(() => expect(sent.some((u) => u.includes("result=out"))).toBe(true));
    fireEvent.press(screen.getByLabelText("Earlier day"));
    await waitFor(() => expect(sent.some((u) => u.includes("date=2026-12-31"))).toBe(true));
  });

  it("steps a day per tap, even before the server answers, and titles the day asked for", async () => {
    routes["GET /staff/check-ins"] = { body: LOG("2027-01-01", [item("c1", "2027-01-01T14:12:00.000Z", "Karthik S", true, "Let in", "Ends in 2 days")]) };
    await show(<CheckInsScreen />);
    await screen.findByText("Karthik S");
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Earlier day"));
      fireEvent.press(screen.getByLabelText("Earlier day"));
    });
    expect(screen.getByText("Wed 30 Dec")).toBeTruthy();
    await waitFor(() => expect(sent.some((u) => u.includes("date=2026-12-30"))).toBe(true));
    await act(async () => {
      fireEvent.press(screen.getByLabelText("Later day"));
    });
    expect(screen.getByText("Yesterday, Thu 31 Dec")).toBeTruthy();
  });

  it("says so when nobody was turned away", async () => {
    routes["GET /staff/check-ins"] = { body: LOG("2027-01-01", []) };
    await show(<CheckInsScreen />);
    expect(await screen.findByText("No check-ins")).toBeTruthy();
  });
});

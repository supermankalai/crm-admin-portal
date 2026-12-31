import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { AppState, Linking, StyleSheet } from "react-native";
import DashboardTab from "@/app/(app)/dashboard";
import FollowUpsScreen from "@/app/(app)/followups";
import { __resetMotionForTests } from "@/components/motion";
import { markCallStarted, takeReturnedCall } from "@/lib/follow-up-queries";
import { targetRoute } from "@/lib/inbox-queries";
import { __resetSessionForTests, __setSessionForTests } from "@/lib/session";
import { NEU } from "@/lib/tokens";

const mockPush = jest.fn();
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => ({}),
  useFocusEffect: (fn: () => void) => fn(),
}));
jest.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: { children: unknown }) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("expo-image", () => ({ Image: () => null }));

describe("follow-ups: routing and the pending call", () => {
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
});

/** 11:00 AM in the gym (Asia/Kolkata) on Sun 27 Dec 2026. */
const NOW = new Date("2026-12-27T05:30:00Z");

const deskGym = { followUps: true, shop: false, slug: "gym-a", name: "Gym A", brandColor: "#ea580c", logoUrl: null, timezone: "Asia/Kolkata", currency: "INR", role: "FRONT_DESK" as const, permissions: ["leads.manage"], access: { writable: true, reason: null, isTrial: false, endsAt: null } };

const LIST = {
  scope: "mine",
  day: "today",
  today: "2026-12-27",
  counts: { overdue: 2, today: 2, tomorrow: 1 },
  progress: { done: 1, total: 3 },
  leads: [
    { id: "l1", name: "Arun Kumar", firstName: "Arun", phone: "+919876543210", stage: "NEW", source: "Walk-in", dueAt: "2026-12-27T05:30:00.000Z", dated: false, note: "New enquiry", unassigned: true, lastContact: null },
    { id: "l2", name: "Meena R", firstName: "Meena", phone: "+919800011122", stage: "TRIAL_BOOKED", source: "Instagram", dueAt: "2026-12-27T08:30:00.000Z", dated: true, note: "Trial today", unassigned: false, lastContact: { kind: "CALL", at: "2026-12-26T06:00:00.000Z", outcome: "NO_ANSWER" } },
  ],
  doneToday: [{ id: "l3", name: "Priya S", outcome: "TALKED", at: "2026-12-27T04:00:00.000Z", next: { kind: "followUp", at: "2026-12-30T05:30:00.000Z" } }],
};

type Call = { method: string; path: string; query: string; body: unknown };
let calls: Call[] = [];
let routes: Record<string, unknown> = {};
let failures: Record<string, { status: number; body: unknown }> = {};
function mockApi() {
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    const [path, query = ""] = url.replace("https://api.test/api/mobile/v1", "").split("?");
    const method = init?.method ?? "GET";
    const key = `${method} ${path}`;
    calls.push({ method, path, query, body: init?.body ? JSON.parse(String(init.body)) : null });
    const failure = failures[key];
    if (failure) return { status: failure.status, ok: false, json: async () => failure.body };
    const body = routes[key];
    const status = body === undefined ? 404 : 200;
    return { status, ok: status < 400, json: async () => body ?? { error: { code: "not_found", message: "Not found" } } };
  }) as unknown as typeof fetch;
}
/** Answers one route with an error from now on. */
function failWith(key: string, status: number, body: unknown) {
  failures[key] = { status, body };
}

async function show(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

let appStateListeners: ((s: string) => void)[] = [];
const appStateListener = (status: string) => appStateListeners.forEach((l) => l(status));
let openURL: jest.SpyInstance;

describe("follow-ups screen", () => {
  beforeEach(() => {
    // Only the clock is frozen; timers stay real so queries and waitFor behave as usual.
    jest.useFakeTimers({ now: NOW, doNotFake: ["nextTick", "setImmediate", "clearImmediate", "setInterval", "clearInterval", "setTimeout", "clearTimeout", "queueMicrotask", "hrtime", "performance", "requestAnimationFrame", "cancelAnimationFrame", "requestIdleCallback", "cancelIdleCallback"] });
    calls = [];
    routes = { "GET /staff/follow-ups": LIST };
    failures = {};
    appStateListeners = [];
    __resetSessionForTests();
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Desk" }, gym: deskGym });
    mockApi();
    openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
    jest.spyOn(AppState, "addEventListener").mockImplementation(((_type: string, listener: (s: string) => void) => {
      appStateListeners.push(listener);
      return { remove: () => (appStateListeners = appStateListeners.filter((l) => l !== listener)) };
    }) as unknown as typeof AppState.addEventListener);
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("lists today's calls with counts, progress and done today", async () => {
    await show(<FollowUpsScreen />);
    expect(await screen.findByText("Arun Kumar")).toBeTruthy();
    expect(screen.getByText("Today 2")).toBeTruthy();
    expect(screen.getByText("1 of 3 done today")).toBeTruthy();
    expect(screen.getByText("Unassigned")).toBeTruthy();
    expect(screen.getByText("Not contacted yet")).toBeTruthy();
    expect(screen.getByText("Called yesterday: no answer")).toBeTruthy();
    expect(screen.getByText("Due now")).toBeTruthy();
    expect(screen.getByText("Done today")).toBeTruthy();
    expect(screen.getByText("Priya S · Talked, interested · Next: Wed 30 Dec, 11:00 AM")).toBeTruthy();
  });

  it("Call dials and the sheet opens on return; saving shows the toast", async () => {
    routes["POST /staff/leads/l1/outcome"] = { outcome: "NO_ANSWER", nextFollowUpAt: "2026-12-28T05:30:00.000Z", trialStartDate: null, lost: false };
    await show(<FollowUpsScreen />);
    await fireEvent.press(await screen.findByLabelText("Call Arun Kumar"));
    expect(openURL).toHaveBeenCalledWith("tel:+919876543210");
    await act(async () => appStateListener("active"));
    expect(await screen.findByText("How did the call go?")).toBeTruthy();
    await fireEvent.press(screen.getByText("No answer"));
    expect(screen.getByLabelText("Tomorrow")).toHaveProp("accessibilityState", expect.objectContaining({ selected: true }));
    await fireEvent.press(screen.getByText("Save"));
    await waitFor(() => expect(calls.find((c) => c.path === "/staff/leads/l1/outcome")?.body).toMatchObject({ outcome: "NO_ANSWER", fromCall: true, dueAt: expect.stringMatching(/T\d\d:\d\d$/) }));
    expect(calls.find((c) => c.path === "/staff/leads/l1/outcome")?.body).toMatchObject({ dueAt: "2026-12-28T11:00", trialDate: null });
    expect(await screen.findByText(/^Saved\. Next call with Arun:/)).toBeTruthy();
    expect(screen.queryByText("How did the call go?")).toBeNull();
  });

  it("coming back without a pending call opens nothing", async () => {
    await show(<FollowUpsScreen />);
    await screen.findByText("Arun Kumar");
    await act(async () => appStateListener("active"));
    expect(screen.queryByText("How did the call go?")).toBeNull();
  });

  it("Done opens 'What happened?'; a trial asks for the day only; a lead in a trial has no trial option", async () => {
    await show(<FollowUpsScreen />);
    await fireEvent.press(await screen.findByLabelText("Done with Arun Kumar"));
    expect(screen.getByText("What happened?")).toBeTruthy();
    expect(screen.getByLabelText("Save")).toHaveProp("accessibilityState", expect.objectContaining({ disabled: true }));
    await fireEvent.press(screen.getByText("Booked a free trial"));
    expect(screen.getByText("Trial day")).toBeTruthy();
    expect(screen.queryByLabelText("Time")).toBeNull();
    // A trial booked for today would come straight back as due now, so the day starts tomorrow.
    expect(screen.queryByLabelText("Today")).toBeNull();
    expect(screen.getByLabelText("Tomorrow")).toHaveProp("accessibilityState", expect.objectContaining({ selected: true }));
    await fireEvent.press(screen.getByText("Cancel"));
    await fireEvent.press(screen.getByLabelText("Done with Meena R"));
    expect(screen.queryByText("Booked a free trial")).toBeNull();
  });

  it("Not interested says the lead moves to Lost and sends no follow-up", async () => {
    routes["POST /staff/leads/l2/outcome"] = { outcome: "NOT_INTERESTED", nextFollowUpAt: null, trialStartDate: null, lost: true };
    await show(<FollowUpsScreen />);
    await fireEvent.press(await screen.findByLabelText("Done with Meena R"));
    await fireEvent.press(screen.getByText("Not interested"));
    expect(screen.getByText("The lead moves to Lost. You can reopen it on the web.")).toBeTruthy();
    expect(screen.queryByLabelText("Time")).toBeNull();
    await fireEvent.press(screen.getByText("Save"));
    await waitFor(() => expect(calls.find((c) => c.path === "/staff/leads/l2/outcome")?.body).toMatchObject({ outcome: "NOT_INTERESTED", fromCall: false, dueAt: null, trialDate: null }));
    expect(await screen.findByText("Moved to Lost.")).toBeTruthy();
  });

  it("a refused save keeps the sheet open with the server's message", async () => {
    failWith("POST /staff/leads/l1/outcome", 422, { error: { code: "validation_error", message: "Choose a time that hasn't passed." } });
    await show(<FollowUpsScreen />);
    await fireEvent.press(await screen.findByLabelText("Done with Arun Kumar"));
    await fireEvent.press(screen.getByText("Busy, call back"));
    await fireEvent.press(screen.getByText("Save"));
    expect(await screen.findByText("Choose a time that hasn't passed.")).toBeTruthy();
    expect(screen.getByText("What happened?")).toBeTruthy();
  });

  it("WhatsApp logs then opens the chat; a read-only refusal shows the server's message", async () => {
    routes["POST /staff/leads/l1/whatsapp"] = { waUrl: "https://wa.me/919876543210" };
    await show(<FollowUpsScreen />);
    await fireEvent.press(await screen.findByLabelText("WhatsApp Arun Kumar"));
    await waitFor(() => expect(openURL).toHaveBeenCalledWith("https://wa.me/919876543210"));
    openURL.mockClear();
    failWith("POST /staff/leads/l1/whatsapp", 409, { error: { code: "read_only", message: "This gym is read-only." } });
    await fireEvent.press(screen.getByLabelText("WhatsApp Arun Kumar"));
    expect(await screen.findByText("This gym is read-only.")).toBeTruthy();
    expect(openURL).not.toHaveBeenCalled();
  });

  it("an empty day says nobody to call", async () => {
    routes["GET /staff/follow-ups"] = { ...LIST, counts: { overdue: 0, today: 0, tomorrow: 0 }, progress: { done: 0, total: 0 }, leads: [], doneToday: [] };
    await show(<FollowUpsScreen />);
    expect(await screen.findByText("Nobody to call")).toBeTruthy();
  });

  it("shows what WhatsApp sent and that they replied", async () => {
    routes["GET /staff/follow-ups"] = {
      ...LIST,
      leads: [
        { ...LIST.leads[0], autoWhatsApp: { at: "2026-12-27T03:30:00.000Z", kind: "LEAD_FIRST", step: 1, of: 3 }, repliedAt: "2026-12-27T04:12:00.000Z", canReadReplies: true },
        { ...LIST.leads[1], autoWhatsApp: { at: "2026-12-26T12:30:00.000Z", kind: "TRIAL_TOMORROW", step: null, of: null }, repliedAt: null, canReadReplies: true },
      ],
    };
    await show(<FollowUpsScreen />);
    expect(await screen.findByText("WhatsApp sent automatically today, 9:00 AM (1 of 3)")).toBeTruthy();
    expect(screen.getByText("Replied on WhatsApp, 9:42 AM")).toBeTruthy();
    expect(screen.getByText("Read it in the gym's WhatsApp, then answer")).toBeTruthy();
    expect(screen.getByText("WhatsApp sent automatically yesterday (Trial is tomorrow)")).toBeTruthy();
    // Only Arun replied.
    expect(screen.getAllByText(/Replied on WhatsApp/)).toHaveLength(1);
  });

  it("a reply the gym can't read in its WhatsApp says to call back", async () => {
    routes["GET /staff/follow-ups"] = { ...LIST, leads: [{ ...LIST.leads[0], autoWhatsApp: null, repliedAt: "2026-12-26T04:12:00.000Z", canReadReplies: false }] };
    await show(<FollowUpsScreen />);
    expect(await screen.findByText("Replied on WhatsApp yesterday, 9:42 AM")).toBeTruthy();
    expect(screen.getByText("Call them back")).toBeTruthy();
    expect(screen.queryByText(/WhatsApp sent automatically/)).toBeNull();
  });

  it("renders an old-shaped response", async () => {
    // LIST is what a server from before follow-ups part 2 sends: no autoWhatsApp, repliedAt or canReadReplies.
    await show(<FollowUpsScreen />);
    expect(await screen.findByText("Arun Kumar")).toBeTruthy();
    expect(screen.getByText("Called yesterday: no answer")).toBeTruthy();
    expect(screen.queryByText(/WhatsApp sent automatically/)).toBeNull();
    expect(screen.queryByText(/Replied on WhatsApp/)).toBeNull();
    expect(screen.queryByText("Call them back")).toBeNull();
  });
});

const DASHBOARD = { today: "2026-12-27", checkInsToday: 12, activeMembers: 140, newThisMonth: 6, currency: "INR", revenue: { todayMinor: 0, monthMinor: 0 }, expiring: [], overdue: { count: 0, totalMinor: 0 }, todaysClasses: [] };
const SUMMARY = { scope: "everyone", toCall: 4, overdue: 1, done: 2, total: 6, next: { id: "l1", name: "Arun Kumar", phone: "+919876543210", dueAt: "2026-12-27T05:30:00.000Z" } };

describe("follow-ups card on the dashboard", () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: NOW, doNotFake: ["nextTick", "setImmediate", "clearImmediate", "setInterval", "clearInterval", "setTimeout", "clearTimeout", "queueMicrotask", "hrtime", "performance", "requestAnimationFrame", "cancelAnimationFrame", "requestIdleCallback", "cancelIdleCallback"] });
    mockPush.mockClear();
    calls = [];
    routes = {};
    failures = {};
    __resetSessionForTests();
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Arun Owner" }, gym: { ...deskGym, role: "OWNER", permissions: ["leads.manage", "reports.view"] } });
    mockApi();
    openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    takeReturnedCall();
  });

  it("shows counts only, and the whole card opens the list", async () => {
    routes["GET /staff/dashboard"] = { ...DASHBOARD, followUps: SUMMARY };
    await show(<DashboardTab />);
    expect(await screen.findByText("4 to call")).toBeTruthy();
    expect(screen.getByText("Follow-ups today")).toBeTruthy();
    expect(screen.getByText("1 overdue")).toBeTruthy();
    expect(screen.getByText("2 of 6 done")).toBeTruthy();
    // No lead names or Call buttons on the dashboard: calling happens in Follow-ups.
    expect(screen.queryByText("Arun Kumar")).toBeNull();
    expect(screen.queryByLabelText("Call Arun Kumar")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Follow-ups today: 4 to call, 1 overdue, 2 of 6 done. Open follow-ups" }));
    expect(mockPush).toHaveBeenCalledWith("/followups");
    expect(openURL).not.toHaveBeenCalled();
  });

  it("the front desk's card is about their own follow-ups", async () => {
    __setSessionForTests({ gym: deskGym });
    routes["GET /staff/dashboard"] = { ...DASHBOARD, revenue: null, overdue: null, followUps: { ...SUMMARY, scope: "mine" } };
    await show(<DashboardTab />);
    expect(await screen.findByText("My follow-ups today")).toBeTruthy();
  });

  it("says nobody to call when the day is clear, and still opens the list", async () => {
    routes["GET /staff/dashboard"] = { ...DASHBOARD, followUps: { ...SUMMARY, toCall: 0, overdue: 0, done: 0, total: 0, next: null } };
    await show(<DashboardTab />);
    expect(await screen.findByText("Nobody to call today")).toBeTruthy();
    expect(screen.queryByText("0 overdue")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Follow-ups today: nobody to call. Open follow-ups" }));
    expect(mockPush).toHaveBeenCalledWith("/followups");
  });

  it("no card when the server sends no follow-ups", async () => {
    routes["GET /staff/dashboard"] = DASHBOARD; // older server: no followUps key
    await show(<DashboardTab />);
    expect(await screen.findByText("Check-ins today")).toBeTruthy();
    expect(screen.queryByText("Follow-ups today")).toBeNull();
  });

  it("no card when follow-ups are not available (null)", async () => {
    routes["GET /staff/dashboard"] = { ...DASHBOARD, followUps: null };
    await show(<DashboardTab />);
    expect(await screen.findByText("Check-ins today")).toBeTruthy();
    expect(screen.queryByText("Follow-ups today")).toBeNull();
  });

  it("the dashboard card shows today's automatic messages", async () => {
    routes["GET /staff/dashboard"] = { ...DASHBOARD, followUps: { ...SUMMARY, autoWhatsApp: { sentToday: 5, repliedToday: 3 } } };
    const first = await show(<DashboardTab />);
    expect(await screen.findByText("GymPilot sent 5 WhatsApp messages to enquiries today")).toBeTruthy();
    expect(screen.getByText("3 replied")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Follow-ups today: 4 to call, 1 overdue, 2 of 6 done. GymPilot sent 5 WhatsApp messages to enquiries today, 3 replied. Open follow-ups" })).toBeTruthy();
    await first.unmount();

    // An older server sends no autoWhatsApp: no line.
    routes["GET /staff/dashboard"] = { ...DASHBOARD, followUps: SUMMARY };
    const second = await show(<DashboardTab />);
    expect(await screen.findByText("4 to call")).toBeTruthy();
    expect(screen.queryByText(/GymPilot sent/)).toBeNull();
    await second.unmount();

    // Nothing sent and nobody replied today: no line either.
    routes["GET /staff/dashboard"] = { ...DASHBOARD, followUps: { ...SUMMARY, autoWhatsApp: { sentToday: 0, repliedToday: 0 } } };
    await show(<DashboardTab />);
    expect(await screen.findByText("4 to call")).toBeTruthy();
    expect(screen.queryByText(/GymPilot sent/)).toBeNull();
    expect(screen.queryByText(/replied$/)).toBeNull();
  });
});

describe("dashboard", () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: NOW, doNotFake: ["nextTick", "setImmediate", "clearImmediate", "setInterval", "clearInterval", "setTimeout", "clearTimeout", "queueMicrotask", "hrtime", "performance", "requestAnimationFrame", "cancelAnimationFrame", "requestIdleCallback", "cancelIdleCallback"] });
    mockPush.mockClear();
    calls = [];
    routes = {};
    failures = {};
    __resetSessionForTests();
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Arun Owner" }, gym: { ...deskGym, role: "OWNER", permissions: ["leads.manage", "reports.view"] } });
    mockApi();
    __resetMotionForTests();
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("dashboard counts up Collected today once and labels it with the real amount", async () => {
    routes["GET /staff/dashboard"] = { ...DASHBOARD, revenue: { todayMinor: 1240000, monthMinor: 32450000 } };
    const first = await show(<DashboardTab />);
    // Screen readers hear the real amount from the first frame, while the number counts up.
    expect(await screen.findByLabelText("₹12,400")).toBeTruthy();
    expect(await screen.findByText("₹12,400")).toBeTruthy();
    expect(screen.getByText("Today is 4% of this month so far")).toBeTruthy();
    await first.unmount();
    // Second visit in the same session: no count, the amount is there at once.
    await show(<DashboardTab />);
    expect(await screen.findByText("Collected today")).toBeTruthy();
    expect(screen.getByText("₹12,400")).toBeTruthy();
  });

  it("Collected today ends on the exact amount, paise included", async () => {
    routes["GET /staff/dashboard"] = { ...DASHBOARD, revenue: { todayMinor: 786950, monthMinor: 32450000 } };
    await show(<DashboardTab />);
    expect(await screen.findByLabelText("Collected today, ₹7,869.50")).toBeTruthy();
    expect(await screen.findByText("₹7,869.50")).toBeTruthy();
  });

  it("greets the owner and leads with money collected; dues open the pending payments list", async () => {
    routes["GET /staff/dashboard"] = { ...DASHBOARD, revenue: { todayMinor: 1240000, monthMinor: 32450000 }, overdue: { count: 6, totalMinor: 1800000 } };
    await show(<DashboardTab />);
    expect(await screen.findByText("Collected today")).toBeTruthy();
    expect(screen.getByRole("header", { name: "Good morning, Arun" })).toBeTruthy();
    expect(screen.getByText("27 December")).toBeTruthy();
    expect(await screen.findByText("₹12,400")).toBeTruthy();
    expect(screen.getByLabelText("Collected today, ₹12,400")).toBeTruthy();
    expect(screen.getByText("This month ₹3,24,500")).toBeTruthy();
    expect(screen.getByText("Check-ins today")).toBeTruthy();
    expect(screen.getByText("+6 this month")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "6 Dues pending, ₹18,000 due" }));
    expect(mockPush).toHaveBeenCalledWith("/members/dues");
  });

  it("the front desk leads with check-ins and sees no money", async () => {
    __setSessionForTests({ user: { id: "u", name: "Nisha" }, gym: deskGym });
    routes["GET /staff/dashboard"] = { ...DASHBOARD, revenue: null, overdue: null };
    await show(<DashboardTab />);
    expect(await screen.findByText("Check-ins today")).toBeTruthy();
    expect(screen.getByRole("header", { name: "Good morning, Nisha" })).toBeTruthy();
    expect(screen.getByText("140 active members")).toBeTruthy();
    expect(screen.getByText("New this month")).toBeTruthy();
    expect(screen.queryByText("Collected today")).toBeNull();
    expect(screen.queryByText("Dues pending")).toBeNull();
    // No Alerts tab for the front desk: the tile is just a number.
    expect(screen.getByText("Expiring in 7 days")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "0 Expiring in 7 days" })).toBeNull();
  });

  it("a front desk allowed to see payments sees dues pending and can open the list", async () => {
    __setSessionForTests({ user: { id: "u", name: "Nisha" }, gym: { ...deskGym, permissions: ["leads.manage", "payments.view"] } });
    routes["GET /staff/dashboard"] = { ...DASHBOARD, revenue: null, overdue: { count: 2, totalMinor: 400000 } };
    await show(<DashboardTab />);
    expect(await screen.findByText("Dues pending")).toBeTruthy();
    expect(screen.getByText("₹4,000 due")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "2 Dues pending, ₹4,000 due" }));
    expect(mockPush).toHaveBeenCalledWith("/members/dues");
  });

  it("lists who is expiring soon with how many days are left", async () => {
    routes["GET /staff/dashboard"] = { ...DASHBOARD, expiring: [{ memberId: "m1", name: "Meena Sundar", plan: "Quarterly", endDate: "2026-12-29" }] };
    await show(<DashboardTab />);
    expect(await screen.findByText("Meena Sundar")).toBeTruthy();
    expect(screen.getByText("In 2 days")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Meena Sundar, Quarterly, ends in 2 days" }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/members/[memberId]", params: { memberId: "m1" } });
  });

  it("sits on the soft surface: the hero raised, the month bar and class times pressed in", async () => {
    const hiit = { id: "c1", className: "HIIT Blast", startsAt: "2026-12-27T12:30:00.000Z", trainer: "Divya", room: "Studio 1", booked: 18, capacity: 20, waitlisted: 0, status: "SCHEDULED", classColor: "#22c55e" };
    routes["GET /staff/dashboard"] = { ...DASHBOARD, revenue: { todayMinor: 1240000, monthMinor: 32450000 }, todaysClasses: [hiit] };
    await show(<DashboardTab />);
    expect(await screen.findByText("HIIT Blast")).toBeTruthy();
    const style = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style) as { boxShadow?: string };
    expect(style("dash-hero").boxShadow).toBe(NEU.dark.raised);
    expect(style("month-bar").boxShadow).toBe(NEU.dark.inset);
    expect(style("class-time").boxShadow).toBe(NEU.dark.inset);
  });
});

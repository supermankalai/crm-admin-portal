import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Linking, Share } from "react-native";
import { addDays } from "@fitcrm/shared/domain/dates";
import AlertsTab from "@/app/(app)/alerts";
import FreezeScreen from "@/app/(app)/more/freeze";
import FriendsScreen from "@/app/(app)/more/friends";
import GuestPassScreen from "@/app/(app)/more/guest-pass";
import { LeadCard } from "@/components/follow-ups/lead-card";
import { MemberCard } from "@/components/home/member-card";
import { __resetMotionForTests } from "@/components/motion";
import { localDay } from "@/lib/format";
import { __resetSessionForTests, __setSessionForTests } from "@/lib/session";

const mockPush = jest.fn();
const mockBack = jest.fn();
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: mockBack, canGoBack: () => true }),
  useLocalSearchParams: () => ({}),
  useFocusEffect: (fn: () => void) => fn(),
}));
jest.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: { children: unknown }) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("expo-image", () => ({ Image: () => null }));

const TZ = "Asia/Kolkata";
const today = () => localDay(new Date().toISOString(), TZ);
const gym = (role: "OWNER" | "FRONT_DESK" | "MEMBER", permissions: string[] = []) => ({
  slug: "gym-a", name: "Iron Temple", brandColor: "#ea580c", logoUrl: null, timezone: TZ, currency: "INR", role, permissions, shop: false, followUps: true, access: { writable: true, reason: null, isTrial: false, endsAt: null },
});

type Reply = { status?: number; body: unknown };
let routes: Record<string, Reply> = {};
const sent: { key: string; body: unknown }[] = [];
function mockApi() {
  sent.length = 0;
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    const path = url.replace("https://api.test/api/mobile/v1", "").split("?")[0];
    const key = `${init?.method ?? "GET"} ${path}`;
    sent.push({ key, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const reply = routes[key] ?? { status: 404, body: { error: { code: "not_found", message: `no mock for ${key}` } } };
    const status = reply.status ?? 200;
    return { status, ok: status < 400, json: async () => reply.body };
  }) as unknown as typeof fetch;
}
const posted = (key: string) => sent.filter((s) => s.key === key);

async function show(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return await render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

const freezeInfo = (over: Record<string, unknown> = {}) => ({
  membership: { id: "ms1", planName: "Quarterly", endDate: addDays(today(), 60), maxDays: 30, usedDays: 10 },
  blocked: null,
  pending: null,
  frozen: null,
  ...over,
});

beforeEach(async () => {
  mockPush.mockClear();
  mockBack.mockClear();
  await AsyncStorage.clear();
  __resetMotionForTests();
  __resetSessionForTests();
  __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Priya Raman" }, gym: gym("MEMBER") });
  routes = {};
  mockApi();
});

describe("freeze my plan", () => {
  it("shows the days left and the new end date, then sends the request", async () => {
    routes["GET /member/freeze"] = { body: freezeInfo() };
    routes["POST /member/freeze/requests"] = { status: 201, body: { id: "fr1", startDate: addDays(today(), 1), days: 15, reason: "MEDICAL", note: null, newEndDate: addDays(today(), 75), createdAt: new Date().toISOString() } };
    await show(<FreezeScreen />);
    expect(await screen.findByText(/20 of 30 freeze days left/)).toBeTruthy();
    await fireEvent.press(screen.getByRole("radio", { name: "15 days" }));
    await fireEvent.press(screen.getByRole("radio", { name: "Medical" }));
    expect(screen.getByTestId("freeze-preview")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Send request" }));
    await waitFor(() => expect(posted("POST /member/freeze/requests")).toHaveLength(1));
    expect(posted("POST /member/freeze/requests")[0].body).toEqual({ startDate: addDays(today(), 1), days: 15, reason: "MEDICAL", note: null });
  });

  it("warns when it's more than the plan has left, but still lets the member ask", async () => {
    routes["GET /member/freeze"] = { body: freezeInfo() };
    await show(<FreezeScreen />);
    await screen.findByText(/freeze days left/);
    await fireEvent.press(screen.getByRole("radio", { name: "30 days" }));
    expect(screen.getByText(/more than the 20 freeze days your plan has left/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send request" })).toBeTruthy();
  });

  it("a waiting request shows instead of the form, with Cancel request", async () => {
    routes["GET /member/freeze"] = { body: freezeInfo({ pending: { id: "fr1", startDate: addDays(today(), 3), days: 7, reason: "TRAVEL", note: null, newEndDate: addDays(today(), 67), createdAt: new Date().toISOString() }, blocked: "You've already asked." }) };
    routes["POST /member/freeze/requests/fr1/cancel"] = { body: { ok: true } };
    await show(<FreezeScreen />);
    expect(await screen.findByText("Waiting for the gym")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send request" })).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Cancel request" }));
    await waitFor(() => expect(posted("POST /member/freeze/requests/fr1/cancel")).toHaveLength(1));
  });

  it("a plan that can't be frozen says so", async () => {
    routes["GET /member/freeze"] = { body: freezeInfo({ blocked: "Your plan can't be frozen. Talk to the front desk." }) };
    await show(<FreezeScreen />);
    expect(await screen.findByText("Your plan can't be frozen. Talk to the front desk.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send request" })).toBeNull();
  });
});

describe("Home plan card with a freeze request", () => {
  it("shows Freeze requested and the member can cancel it", async () => {
    routes["GET /member/home/summary"] = { body: { planName: "Quarterly", state: "active", daysLeft: 40, visitsThisMonth: 3, nextClass: null, freezeRequest: { id: "fr1", startDate: addDays(today(), 3), days: 15, newEndDate: addDays(today(), 55) } } };
    routes["GET /member/membership"] = { body: { member: { name: "Priya Raman", memberNumber: "M-000042", photoUrl: null, gender: null }, current: null, upcoming: [], past: [], renewal: null, rules: { bookingDaysAhead: 7, cancelHoursBefore: 2 } } };
    routes["POST /member/freeze/requests/fr1/cancel"] = { body: { ok: true } };
    await show(<MemberCard onRenew={() => undefined} />);
    expect(await screen.findByText("Freeze requested")).toBeTruthy();
    expect(screen.getByText(/You asked to freeze for 15 days/)).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Cancel freeze request" }));
    await waitFor(() => expect(posted("POST /member/freeze/requests/fr1/cancel")).toHaveLength(1));
  });

  it("an older server without the field shows the plan as before", async () => {
    routes["GET /member/home/summary"] = { body: { planName: "Quarterly", state: "active", daysLeft: 40, visitsThisMonth: 3, nextClass: null } };
    routes["GET /member/membership"] = { body: { member: { name: "Priya Raman", memberNumber: "M-000042", photoUrl: null, gender: null }, current: null, upcoming: [], past: [], renewal: null, rules: { bookingDaysAhead: 7, cancelHoursBefore: 2 } } };
    await show(<MemberCard onRenew={() => undefined} />);
    expect(await screen.findByText("Active")).toBeTruthy();
    expect(screen.queryByTestId("freeze-asked")).toBeNull();
  });
});

const referrals = (over: Record<string, unknown> = {}) => ({
  enabled: true, gymName: "Iron Temple", passesPerMonth: 2, passesLeft: 1, rewardDays: 15, earnedDays: 15, code: "PRIYA42", shareUrl: "https://gym-a.example/join?src=referral&ref=PRIYA42", blocked: null,
  invites: [
    { name: "Ravi K", status: "joined", createdAt: "2026-12-01T05:00:00.000Z", visitDate: "2026-12-02", joinedAt: "2026-12-05T05:00:00.000Z", rewardDays: 15 },
    { name: "Sita M", status: "visiting", createdAt: "2026-12-20T05:00:00.000Z", visitDate: "2026-12-30", joinedAt: null, rewardDays: null },
  ],
  ...over,
});

describe("bring a friend", () => {
  it("shows passes left, the reward, the code, and who the member invited", async () => {
    routes["GET /member/referrals"] = { body: referrals() };
    const shared = jest.spyOn(Share, "share").mockResolvedValue({ action: "sharedAction" });
    await show(<FriendsScreen />);
    expect(await screen.findByLabelText("1 of 2 left")).toBeTruthy();
    expect(screen.getByText("Refer a friend: get 15 days free")).toBeTruthy();
    expect(screen.getByText("PRIYA42")).toBeTruthy();
    expect(screen.getByText("Joined · 15 days added to your plan")).toBeTruthy();
    expect(screen.getByText("Guest pass")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Share my link" }));
    expect(shared).toHaveBeenCalledWith({ message: expect.stringContaining("ref=PRIYA42") });
    await fireEvent.press(screen.getByRole("button", { name: "Send a guest pass" }));
    expect(mockPush).toHaveBeenCalledWith("/more/guest-pass");
  });

  it("says when the gym has guest passes off", async () => {
    routes["GET /member/referrals"] = { body: referrals({ enabled: false }) };
    await show(<FriendsScreen />);
    expect(await screen.findByText("Guest passes are off")).toBeTruthy();
  });
});

describe("send a guest pass", () => {
  it("needs the friend's agreement, then opens WhatsApp with the invite", async () => {
    routes["GET /member/referrals"] = { body: referrals() };
    routes["POST /member/guest-passes"] = { status: 201, body: { visitDate: addDays(today(), 1), message: "Hi Arun!", whatsappUrl: "https://wa.me/919876543210?text=Hi%20Arun!" } };
    const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
    await show(<GuestPassScreen />);
    expect(await screen.findByText(/1 guest pass left this month/)).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Name"), "Arun Kumar");
    await fireEvent.changeText(screen.getByLabelText("WhatsApp number"), "98765 43210");
    await fireEvent.press(screen.getByRole("button", { name: "Send on WhatsApp" }));
    expect(await screen.findByText(/Ask your friend first/)).toBeTruthy();
    expect(posted("POST /member/guest-passes")).toHaveLength(0);

    await fireEvent.press(screen.getByRole("checkbox"));
    await fireEvent.press(screen.getByRole("button", { name: "Send on WhatsApp" }));
    await waitFor(() => expect(openURL).toHaveBeenCalledWith("https://wa.me/919876543210?text=Hi%20Arun!"));
    expect(posted("POST /member/guest-passes")[0].body).toEqual({ name: "Arun Kumar", phone: "98765 43210", visitDate: addDays(today(), 1), agreed: true });
    expect(mockBack).toHaveBeenCalled();
  });

  it("shows the server's answer when the number can't get a pass", async () => {
    routes["GET /member/referrals"] = { body: referrals() };
    routes["POST /member/guest-passes"] = { status: 422, body: { error: { code: "validation", message: "This number can't get a guest pass. Ask the front desk." } } };
    await show(<GuestPassScreen />);
    await screen.findByText(/guest pass left/);
    await fireEvent.changeText(screen.getByLabelText("Name"), "Arun Kumar");
    await fireEvent.changeText(screen.getByLabelText("WhatsApp number"), "98765 43210");
    await fireEvent.press(screen.getByRole("checkbox"));
    await fireEvent.press(screen.getByRole("button", { name: "Send on WhatsApp" }));
    expect(await screen.findByText("This number can't get a guest pass. Ask the front desk.")).toBeTruthy();
  });
});

const alerts = (freezeRequests: unknown) => ({ currency: "INR", expiring: [], overdue: [], fullClasses: [], freezeRequests });
const request = (over: Record<string, unknown> = {}) => ({
  id: "fr1", memberId: "m1", memberName: "Priya Raman", memberNumber: "M-000042", planName: "Quarterly", startDate: addDays(today(), 3), days: 15, reason: "TRAVEL", reasonLabel: "Travel", note: "Going home",
  createdAt: new Date().toISOString(), endDate: addDays(today(), 60), newEndDate: addDays(today(), 75), maxDays: 30, usedDays: 0, overLimit: false, problem: null, ...over,
});

describe("Alerts: freeze requests", () => {
  beforeEach(() => __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Owner" }, gym: gym("OWNER", ["members.edit", "dashboard.view"]) }));

  it("lists them with the new end date; Approve sends it", async () => {
    routes["GET /staff/alerts"] = { body: alerts([request()]) };
    routes["POST /staff/freeze-requests/fr1/approve"] = { body: { freezeStart: addDays(today(), 3), freezeEnd: addDays(today(), 17), newEndDate: addDays(today(), 75), overLimit: false } };
    await show(<AlertsTab />);
    expect(await screen.findByText("Freeze requests")).toBeTruthy();
    expect(screen.getByText(/15 days from .* · Travel: "Going home"/)).toBeTruthy();
    expect(screen.getByText("Fits plan")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Approve Priya Raman's freeze" }));
    await waitFor(() => expect(posted("POST /staff/freeze-requests/fr1/approve")).toHaveLength(1));
  });

  it("Decline asks for the reason the member will see", async () => {
    routes["GET /staff/alerts"] = { body: alerts([request({ overLimit: true, usedDays: 25 })]) };
    routes["POST /staff/freeze-requests/fr1/decline"] = { body: { ok: true } };
    await show(<AlertsTab />);
    expect(await screen.findByText("Over limit")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Decline Priya Raman's freeze" }));
    await fireEvent.press(screen.getByRole("button", { name: "Decline Priya Raman's freeze" }));
    expect(await screen.findByText("Say why, so the member knows.")).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText("Reason the member will see"), "Busy season");
    await fireEvent.press(screen.getByRole("button", { name: "Decline Priya Raman's freeze" }));
    await waitFor(() => expect(posted("POST /staff/freeze-requests/fr1/decline")[0]?.body).toEqual({ note: "Busy season" }));
  });

  it("no group for the front desk (null) or an older server (absent)", async () => {
    routes["GET /staff/alerts"] = { body: { currency: "INR", expiring: [], overdue: [], fullClasses: [] } };
    const { unmount } = await show(<AlertsTab />);
    expect(await screen.findByText("Memberships ending in 7 days")).toBeTruthy();
    expect(screen.queryByText("Freeze requests")).toBeNull();
    await unmount();
    routes["GET /staff/alerts"] = { body: alerts(null) };
    await show(<AlertsTab />);
    expect(await screen.findByText("Memberships ending in 7 days")).toBeTruthy();
    expect(screen.queryByText("Freeze requests")).toBeNull();
  });
});

describe("Follow-ups: a member's guest", () => {
  const lead = (guestOf: unknown) => ({
    id: "l1", name: "Arun Kumar", firstName: "Arun", phone: "+919876543210", stage: "NEW", source: "Referral", dueAt: new Date().toISOString(), dated: true, note: "Guest of Priya Raman", unassigned: false, lastContact: null, guestOf,
  });

  it("shows Guest today and whose guest they are", async () => {
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Desk" }, gym: gym("FRONT_DESK", ["leads.manage"]) });
    await show(<LeadCard lead={lead({ memberName: "Priya Raman", memberNumber: "M-000042", visitDate: today(), sentAt: new Date().toISOString() }) as never} now={new Date()} tz={TZ} showUnassigned onDone={() => undefined} />);
    expect(screen.getByText("Guest today")).toBeTruthy();
    expect(screen.getByText("Guest of Priya Raman · M-000042")).toBeTruthy();
    expect(screen.getByText(/Free visit today/)).toBeTruthy();
  });

  it("a lead that isn't a guest shows no guest box", async () => {
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Desk" }, gym: gym("FRONT_DESK", ["leads.manage"]) });
    await show(<LeadCard lead={lead(undefined) as never} now={new Date()} tz={TZ} showUnassigned onDone={() => undefined} />);
    expect(screen.queryByTestId("guest-of")).toBeNull();
  });
});

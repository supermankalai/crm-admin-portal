import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";
import ClientsTab from "@/app/(app)/clients/index";
import NewEnquiry from "@/app/(app)/members/enquiry";
import MembersTab from "@/app/(app)/members/index";
import PlansTab from "@/app/(app)/plans/index";
import { QuickActionsSheet } from "@/components/quick-actions-sheet";
import { __resetMotionForTests } from "@/components/motion";
import { __resetSessionForTests, __setSessionForTests } from "@/lib/session";

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockSetParams = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: jest.fn(), canGoBack: () => true, setParams: mockSetParams }),
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (fn: () => void) => fn(),
}));
jest.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: { children: unknown }) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("expo-image", () => ({ Image: () => null }));

const TZ = "Asia/Kolkata";
const ALL = ["members.view", "members.create", "payments.record", "leads.manage", "members.edit", "shop.orders", "classes.view"];
const gym = (role: "OWNER" | "FRONT_DESK" | "TRAINER" | "MEMBER", permissions: string[] = ALL) => ({
  slug: "gym-a", name: "Iron Temple", brandColor: "#ea580c", logoUrl: null, timezone: TZ, currency: "INR", role, permissions, shop: true, studio: true, followUps: true,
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

const memberRow = { id: "m1", memberNumber: "M-000042", name: "Priya Raman", phone: null, status: "active", planName: "Pro", endDate: "2027-01-21", lastVisit: null };

beforeEach(async () => {
  mockPush.mockClear();
  mockReplace.mockClear();
  mockSetParams.mockClear();
  mockParams = {};
  await AsyncStorage.clear();
  __resetMotionForTests();
  __resetSessionForTests();
  __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Meena" }, gym: gym("OWNER") });
  routes = { "GET /staff/members": { body: { items: [memberRow], nextCursor: null, total: 1 } } };
  mockApi();
});

describe("members list from Quick actions", () => {
  it("Sell a plan: asks to pick the member, then opens selling for them", async () => {
    mockParams = { pick: "sell" };
    await show(<MembersTab />);
    expect(await screen.findByText("Pick who to sell a plan to")).toBeTruthy();
    await fireEvent.press(await screen.findByLabelText(/Priya Raman, member M-000042/));
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/members/sell", params: { memberId: "m1" } });
  });

  it("Collect payment: asks to pick who is paying, then opens their page", async () => {
    mockParams = { pick: "pay" };
    await show(<MembersTab />);
    expect(await screen.findByText("Pick the member who is paying")).toBeTruthy();
    await fireEvent.press(await screen.findByLabelText(/Priya Raman, member M-000042/));
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/members/[memberId]", params: { memberId: "m1" } });
  });

  it("Expiring soon: opens on the Ending this week filter", async () => {
    mockParams = { status: "ending" };
    await show(<MembersTab />);
    expect(await screen.findByText("Priya Raman")).toBeTruthy();
    expect(sent.some((s) => s.key === "GET /staff/members" && s.url.includes("status=ending"))).toBe(true);
    expect(screen.getByRole("radio", { name: "Ending this week", checked: true })).toBeTruthy();
  });
});

describe("trainer lists from Quick actions", () => {
  beforeEach(() => __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Divya" }, gym: gym("TRAINER", ["members.view", "workouts.manage"]) }));

  it("Log PT session: pick the client, then the session form opens for them", async () => {
    mockParams = { pick: "session" };
    routes["GET /trainer/clients"] = { body: { clients: [{ memberId: "m1", name: "Priya Raman", memberNumber: "M-000042", status: "active", lastVisit: null, activePlan: null, nextSession: null }] } };
    await show(<ClientsTab />);
    expect(await screen.findByText("Pick the client for the PT session")).toBeTruthy();
    await fireEvent.press(await screen.findByText("Priya Raman"));
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/clients/session", params: { memberId: "m1", name: "Priya Raman" } });
  });

  it("Assign a plan: pick a template, then choose who gets it", async () => {
    mockParams = { pick: "assign" };
    routes["GET /trainer/workout-plans"] = { body: { plans: [{ id: "p1", title: "Beginner 3-day", status: "ACTIVE", member: null, dayCount: 3, updatedAt: new Date().toISOString() }] } };
    await show(<PlansTab />);
    expect(await screen.findByText("Pick the template to assign")).toBeTruthy();
    await fireEvent.press(await screen.findByText("Beginner 3-day"));
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/plans/assign", params: { planId: "p1", title: "Beginner 3-day" } });
  });
});

describe("Add enquiry", () => {
  beforeEach(() => __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Meena" }, gym: gym("FRONT_DESK") }));

  it("saves the enquiry with where they heard of the gym and their WhatsApp agreement", async () => {
    routes["POST /staff/leads"] = { status: 201, body: { leadId: "l1", existing: false } };
    await show(<NewEnquiry />);
    await fireEvent.changeText(screen.getByLabelText("First name"), "Ravi");
    await fireEvent.changeText(screen.getByLabelText("Phone"), "98888 22222");
    await fireEvent.press(screen.getByRole("radio", { name: "Phone call" }));
    await fireEvent.press(screen.getByRole("radio", { name: "Weight loss" }));
    await fireEvent.press(screen.getByRole("checkbox"));
    await fireEvent.press(screen.getByRole("button", { name: "Save enquiry" }));
    expect(await screen.findByText("Enquiry saved")).toBeTruthy();
    expect(sent.find((s) => s.key === "POST /staff/leads")?.body).toEqual({ firstName: "Ravi", lastName: "", phone: "98888 22222", source: "PHONE", goal: "WEIGHT_LOSS", note: "", whatsappAgreed: true });
    await fireEvent.press(screen.getByRole("button", { name: "Open follow-ups" }));
    expect(mockReplace).toHaveBeenCalledWith("/followups");
  });

  it("says so when the number is already an enquiry", async () => {
    routes["POST /staff/leads"] = { status: 201, body: { leadId: "l1", existing: true } };
    await show(<NewEnquiry />);
    await fireEvent.changeText(screen.getByLabelText("First name"), "Ravi");
    await fireEvent.changeText(screen.getByLabelText("Phone"), "98888 22222");
    await fireEvent.press(screen.getByRole("button", { name: "Save enquiry" }));
    expect(await screen.findByText("Already an enquiry")).toBeTruthy();
    expect(screen.getByText(/noted that they asked again/)).toBeTruthy();
  });

  it("shows the server's field errors", async () => {
    routes["POST /staff/leads"] = { status: 422, body: { error: { code: "validation_failed", message: "Check the form", fieldErrors: { phone: ["Enter a valid phone number"] } } } };
    await show(<NewEnquiry />);
    await fireEvent.changeText(screen.getByLabelText("First name"), "Ravi");
    await fireEvent.press(screen.getByRole("button", { name: "Save enquiry" }));
    expect(await screen.findByText("Enter a valid phone number")).toBeTruthy();
  });
});

describe("Quick actions sheet", () => {
  it("shows the role's tiles with waiting counts and opens the chosen screen", async () => {
    const onClose = jest.fn();
    await show(<QuickActionsSheet open onClose={onClose} onRenew={jest.fn()} data={{ followUpsToCall: 6, freezeRequests: 2 }} />);
    expect(screen.getByText("Quick actions")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Follow-ups, 6 waiting" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Freeze requests, 2 waiting" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Sell a plan" }));
    expect(onClose).toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith("/members?pick=sell");
  });

  it("opens screens inside More over the More menu, and Renew through the renew sheet", async () => {
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Priya" }, gym: gym("MEMBER", []) });
    const onRenew = jest.fn();
    await show(<QuickActionsSheet open onClose={jest.fn()} onRenew={onRenew} data={{ daysLeft: 3 }} />);
    await fireEvent.press(screen.getByRole("button", { name: "Bring a friend" }));
    expect(mockPush).toHaveBeenCalledWith("/more/friends", { withAnchor: true });
    await fireEvent.press(screen.getByRole("button", { name: "Renew plan" }));
    expect(onRenew).toHaveBeenCalled();
  });

  it("closes from the close button", async () => {
    const onClose = jest.fn();
    await show(<QuickActionsSheet open onClose={onClose} onRenew={jest.fn()} data={{}} />);
    await fireEvent.press(screen.getByRole("button", { name: "Close quick actions" }));
    expect(onClose).toHaveBeenCalled();
  });
});

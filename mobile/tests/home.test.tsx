import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import HomeScreen from "@/app/(app)/home";
import AnnouncementsScreen from "@/app/(app)/more/announcements";
import MoreScreen from "@/app/(app)/more/index";
import { __resetCartForTests } from "@/lib/cart";
import { weeklyVisits } from "@/lib/home";
import { __resetSessionForTests, __setSessionForTests } from "@/lib/session";

const mockPush = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (fn: () => void) => fn(),
}));
jest.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: { children: unknown }) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("expo-image", () => ({ Image: () => null }));

const gym = (over: Record<string, unknown> = {}) => ({
  shop: true, shopOrders: true, phone: "+91 98765 43210", address: "12 MG Road, Chennai",
  slug: "gym-a", name: "Iron Temple", brandColor: "#ea580c", logoUrl: null, timezone: "Asia/Kolkata", currency: "INR", role: "MEMBER" as const, permissions: [], access: { writable: true, reason: null, isTrial: false, endsAt: null },
  ...over,
});

const designed = (id: string, title: string, over: Record<string, unknown> = {}) => ({
  id, kind: "DESIGNED", theme: "BRAND", label: null, title, subtitle: null, altText: null, imageUrl: null, imageKey: null, action: "NONE", buttonText: "", product: null, announcementId: null, ...over,
});
const bar = { id: "p2", name: "Protein bar", priceMinor: 9900, currency: "INR", photoUrl: null, options: [], inStock: true };
const whey = { id: "p1", name: "Whey Protein", priceMinor: 249900, currency: "INR", photoUrl: null, options: ["Chocolate", "Vanilla"], inStock: true };

type Reply = { status?: number; body: unknown };
let routes: Record<string, Reply> = {};
function mockApi() {
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    const path = url.replace("https://api.test/api/mobile/v1", "").split("?")[0];
    const key = `${init?.method ?? "GET"} ${path}`;
    const reply = routes[key] ?? { status: 404, body: { error: { code: "not_found", message: `no mock for ${key}` } } };
    const status = reply.status ?? 200;
    return { status, ok: status < 400, json: async () => reply.body };
  }) as unknown as typeof fetch;
}

function baseRoutes() {
  routes = {
    "GET /member/home/summary": { body: { planName: "Quarterly", state: "active", daysLeft: 18, visitsThisMonth: 14, nextClass: { name: "Morning Yoga", startsAt: "2026-12-23T01:30:00.000Z" } } },
    "GET /member/home/banners": { body: { banners: [] } },
    "GET /member/membership": { body: { member: { name: "Priya Raman", memberNumber: "M-0042", photoUrl: null, gender: null }, current: null, upcoming: [], past: [], renewal: null, rules: { bookingDaysAhead: 7, cancelHoursBefore: 2 } } },
    "GET /announcements": { body: { items: [{ id: "a1", title: "Pongal hours", body: "Open 6 to 12 on Pongal.", audience: "MEMBERS", publishedAt: "2026-12-20T04:00:00.000Z" }] } },
    "GET /notifications": { body: { items: [], nextCursor: null, unread: 2 } },
    "GET /member/progress": { body: { entries: [], photos: [] } },
    "GET /member/attendance": { body: { items: [], nextCursor: null } },
  };
}

async function show(ui: React.ReactElement = <HomeScreen />) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

beforeEach(async () => {
  mockPush.mockClear();
  mockParams = {};
  await AsyncStorage.clear();
  __resetCartForTests();
  __resetSessionForTests();
  __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Priya Raman" }, gym: gym() });
  baseRoutes();
  mockApi();
});

describe("member home", () => {
  it("shows the member card from summary", async () => {
    await show();
    expect(await screen.findByText("18 days left")).toBeTruthy();
    expect(screen.getByText("14 visits this month")).toBeTruthy();
    expect(screen.getByText(/Morning Yoga/)).toBeTruthy();
    expect(screen.getByText("Quarterly")).toBeTruthy();
    expect(await screen.findByLabelText("Notifications, 2 unread")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Check-in card"));
    expect(mockPush).toHaveBeenCalledWith("/card");
  });

  it("frozen plan shows Frozen and no plan shows No active plan", async () => {
    routes["GET /member/home/summary"] = { body: { planName: "Quarterly", state: "frozen", daysLeft: null, visitsThisMonth: 0, nextClass: null } };
    const { unmount } = await show();
    expect(await screen.findByText("Frozen")).toBeTruthy();
    await unmount();
    routes["GET /member/home/summary"] = { body: { planName: null, state: "none", daysLeft: null, visitsThisMonth: 0, nextClass: null } };
    await show();
    expect(await screen.findByText("No active plan")).toBeTruthy();
  });

  it("banner Add to cart adds a product without options", async () => {
    routes["GET /member/home/banners"] = { body: { banners: [designed("b1", "Protein bar deal", { action: "PRODUCT", buttonText: "Add to cart", product: bar })] } };
    await show();
    expect(await screen.findByLabelText("Protein bar deal")).toBeTruthy();
    expect(screen.queryByLabelText(/^Cart, 1 item/)).toBeNull();
    await fireEvent.press(screen.getByLabelText("Add Protein bar to cart"));
    expect(await screen.findByLabelText("Cart, 1 item")).toBeTruthy();
    expect(JSON.parse((await AsyncStorage.getItem("cart:gym-a"))!)).toEqual([{ productId: "p2", option: null, quantity: 1 }]);
  });

  it("banner Add to cart opens the option sheet for a product with options", async () => {
    routes["GET /member/home/banners"] = { body: { banners: [designed("b1", "Whey week", { action: "PRODUCT", buttonText: "Add to cart", product: whey })] } };
    await show();
    await fireEvent.press(await screen.findByLabelText("Add Whey Protein to cart"));
    expect(await screen.findByText("Choose a flavour or size")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Chocolate"));
    expect(await screen.findByLabelText("Cart, 1 item")).toBeTruthy();
    expect(JSON.parse((await AsyncStorage.getItem("cart:gym-a"))!)).toEqual([{ productId: "p1", option: "Chocolate", quantity: 1 }]);
  });

  it("Read more opens the announcement", async () => {
    routes["GET /member/home/banners"] = { body: { banners: [designed("b1", "Pongal hours", { action: "ANNOUNCEMENT", buttonText: "Read more", announcementId: "a1" }), designed("b2", "Second"), designed("b3", "Third")] } };
    await show();
    expect(await screen.findByLabelText("Show offer 2 of 3")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Read more"));
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/more/announcements", params: { id: "a1" } });
  });

  it("a failing banners request still shows announcements and the card", async () => {
    routes["GET /member/home/banners"] = { status: 500, body: { error: { code: "server_error", message: "Something went wrong" } } };
    await show();
    expect(await screen.findByText("18 days left")).toBeTruthy();
    expect(await screen.findByText("Pongal hours")).toBeTruthy();
    expect(screen.getByLabelText("See all announcements")).toBeTruthy();
    expect(screen.getByLabelText("Track progress")).toBeTruthy();
  });

  it("Renew plan shows the gym phone", async () => {
    await show();
    await fireEvent.press(await screen.findByLabelText("Renew plan"));
    expect(await screen.findByText("+91 98765 43210")).toBeTruthy();
    expect(screen.getByText("12 MG Road, Chennai")).toBeTruthy();
  });

  it("cart icon hidden when the gym has no shop", async () => {
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Priya Raman" }, gym: gym({ shop: false, shopOrders: false }) });
    await show();
    expect(await screen.findByText("18 days left")).toBeTruthy();
    expect(screen.queryByLabelText(/^Cart/)).toBeNull();
    await waitFor(() => expect(screen.getByLabelText("Notifications, 2 unread")).toBeTruthy());
  });

  it("chart switches between weight and visits", async () => {
    routes["GET /member/progress"] = { body: { entries: [{ id: "e1", recordedOn: "2026-12-01", values: { weightKg: 72 } }, { id: "e2", recordedOn: "2026-12-15", values: { weightKg: 71 } }], photos: [] } };
    await show();
    expect(await screen.findByLabelText(/Weight chart/)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Visits"));
    expect(screen.getByLabelText("Visits").props.accessibilityState).toMatchObject({ selected: true });
  });
});

describe("home without polling or made-up numbers", () => {
  it("shows the name from the cached membership, not the live card", async () => {
    await show();
    expect(await screen.findByText("Priya Raman")).toBeTruthy();
    expect(screen.getByText("M-0042")).toBeTruthy();
    const calls = (global.fetch as jest.Mock).mock.calls.map((c) => String(c[0]));
    expect(calls.some((u) => u.includes("/member/card"))).toBe(false);
  });

  it("a failing progress request shows an error line, not zeros or Log your weight", async () => {
    routes["GET /member/progress"] = { status: 500, body: { error: { code: "server_error", message: "Something went wrong" } } };
    routes["GET /member/attendance"] = { status: 500, body: { error: { code: "server_error", message: "Something went wrong" } } };
    await show();
    expect(await screen.findByLabelText("Couldn't load your progress. Try again")).toBeTruthy();
    expect(screen.queryByText("Log your weight")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Visits"));
    expect(screen.getByLabelText("Couldn't load your progress. Try again")).toBeTruthy();
    expect(screen.queryByLabelText(/Visits per week chart/)).toBeNull();
  });
});

describe("reaching an announcement and progress", () => {
  it("the announcements screen marks the one opened from Home", async () => {
    routes["GET /announcements"] = { body: { items: [
      { id: "a1", title: "Pongal hours", body: "x", audience: "MEMBERS", publishedAt: "2026-12-20T04:00:00.000Z" },
      { id: "a2", title: "New HIIT class", body: "y", audience: "EVERYONE", publishedAt: "2026-12-19T04:00:00.000Z" },
    ] } };
    mockParams = { id: "a2" };
    await show(<AnnouncementsScreen />);
    expect(await screen.findByLabelText(/New HIIT class/)).toBeTruthy();
    expect(screen.getByLabelText(/New HIIT class/).props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByLabelText(/Pongal hours/).props.accessibilityState).toMatchObject({ selected: false });
  });

  it("More lists Progress when the Shop tab has taken its place", async () => {
    routes["GET /me"] = { body: { user: { id: "u", name: "Priya Raman", email: null, phone: null, isSuperAdmin: false }, gyms: [] } };
    const { unmount } = await show(<MoreScreen />);
    expect(await screen.findByText("Priya Raman")).toBeTruthy();
    expect(screen.getByText("Progress")).toBeTruthy();
    await unmount();
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Priya Raman" }, gym: gym({ shop: false }) });
    await show(<MoreScreen />);
    expect(await screen.findByText("Priya Raman")).toBeTruthy();
    expect(screen.queryByText("Progress")).toBeNull();
  });
});

describe("weeklyVisits", () => {
  it("counts allowed check-ins per gym-local week for the last 8 weeks", () => {
    const items = [
      { checkedInAt: "2026-12-21T20:00:00.000Z", allowed: true }, // 22 Dec 01:30 in Kolkata: this week
      { checkedInAt: "2026-12-20T10:00:00.000Z", allowed: true },
      { checkedInAt: "2026-12-20T11:00:00.000Z", allowed: false }, // denied: not a visit
      { checkedInAt: "2026-10-01T10:00:00.000Z", allowed: true }, // older than 8 weeks
    ];
    const weeks = weeklyVisits(items, "2026-12-22", "Asia/Kolkata");
    expect(weeks).toHaveLength(8);
    expect(weeks[7]).toEqual({ date: "2026-12-16", value: 2 });
    expect(weeks[0].date).toBe("2026-10-28");
    expect(weeks.reduce((n, w) => n + w.value, 0)).toBe(2);
  });
});

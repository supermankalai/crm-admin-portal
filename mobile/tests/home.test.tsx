import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import HomeScreen from "@/app/(app)/home";
import AnnouncementsScreen from "@/app/(app)/more/announcements";
import MoreScreen from "@/app/(app)/more/index";
import { planCardColours } from "@/components/home/member-card";
import { __resetMotionForTests } from "@/components/motion";
import { contrastRatio, hslToHex, overColour } from "@/lib/colors";
import { __resetCartForTests } from "@/lib/cart";
import { weeklyVisits } from "@/lib/home";
import { withAlpha } from "@/lib/palette";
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
const mockPicker = { granted: true, uri: "file:///photo.jpg" as string | null };
jest.mock("expo-image-picker", () => ({
  requestMediaLibraryPermissionsAsync: async () => ({ granted: mockPicker.granted }),
  requestCameraPermissionsAsync: async () => ({ granted: mockPicker.granted }),
  launchImageLibraryAsync: async () => (mockPicker.uri ? { canceled: false, assets: [{ uri: mockPicker.uri }] } : { canceled: true, assets: [] }),
  launchCameraAsync: async () => (mockPicker.uri ? { canceled: false, assets: [{ uri: mockPicker.uri }] } : { canceled: true, assets: [] }),
}));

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
const sent: { key: string; body: unknown }[] = [];
function mockApi() {
  sent.length = 0;
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    const path = url.replace("https://api.test/api/mobile/v1", "").split("?")[0];
    const key = `${init?.method ?? "GET"} ${path}`;
    sent.push({ key, body: init?.body });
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
    "GET /member/shop/products": { body: { products: [{ ...whey, description: null, category: "SUPPLEMENTS" }, { ...bar, description: null, category: "DRINKS_SNACKS" }] } },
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
  __resetMotionForTests();
  __resetSessionForTests();
  __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Priya Raman" }, gym: gym() });
  baseRoutes();
  mockApi();
});

describe("member home", () => {
  it("shows the member card from summary", async () => {
    await show();
    expect(await screen.findByLabelText("18 days left")).toBeTruthy();
    expect(screen.getByText("14 visits this month")).toBeTruthy();
    expect(screen.getByText(/Morning Yoga/)).toBeTruthy();
    expect(screen.getByText("Quarterly")).toBeTruthy();
    expect(await screen.findByLabelText("Notifications, 2 unread")).toBeTruthy();
    // The gym-coloured band greets the member by first name.
    expect(screen.getByRole("header", { name: "Hi, Priya" })).toBeTruthy();
    // The check-in card isn't needed on Home any more (the owner's call).
    expect(screen.queryByLabelText("Check-in card")).toBeNull();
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
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/more/announcements", params: { id: "a1" } }, { withAnchor: true });
  });

  it("a failing banners request still shows announcements and the card", async () => {
    routes["GET /member/home/banners"] = { status: 500, body: { error: { code: "server_error", message: "Something went wrong" } } };
    await show();
    expect(await screen.findByLabelText("18 days left")).toBeTruthy();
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
    expect(await screen.findByLabelText("18 days left")).toBeTruthy();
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

describe("plan card", () => {
  it("plan card: the corner highlight and the darker end never lower the text's contrast, across a grid of gym colours", () => {
    const white = hslToHex(0, 0, 1);
    const grid = ["#DC2626", "#2563EB", "#7C3AED", "#6978a5", "#1e78e1", "#4b873c", "#787887", "#E0CE3A", "#0A3D12", "#EA580C", "#4338CA"];
    for (let h = 0; h < 12; h++) for (const s of [0.5, 0.75, 1]) for (const l of [0.3, 0.45, 0.6, 0.75]) grid.push(hslToHex(h / 12, s, l));
    for (const base of grid) {
      const c = planCardColours(base);
      // White or near-black text can't always reach 4.5 on a mid colour; it must never get worse than that.
      const floor = Math.min(4.5, contrastRatio(c.text, base)) - 1e-6;
      const glowed = overColour(withAlpha(white, c.glow), base);
      expect([base, contrastRatio(c.text, glowed) >= floor, contrastRatio(c.text, c.end) >= floor]).toEqual([base, true, true]);
    }
  });

  it("plan card: days left counts up once and is labelled", async () => {
    const first = await show();
    // Screen readers hear the whole line while the number counts up to the real value.
    expect(await screen.findByLabelText("18 days left")).toBeTruthy();
    expect(await screen.findByText("18")).toBeTruthy();
    await first.unmount();
    // Back on Home in the same session: no second count.
    await show();
    expect(await screen.findByLabelText("18 days left")).toBeTruthy();
    expect(screen.getByText("18")).toBeTruthy();
  });

  it("plan card text and Renew button are readable on the gym colour", async () => {
    for (const base of ["#E0CE3A", "#0A3D12", "#EA580C", "#4338CA"]) {
      const c = planCardColours(base);
      // Readable on the gym colour and on the darker end of the gradient.
      expect([base, "text", contrastRatio(c.text, base) >= 4.5, contrastRatio(c.text, c.end) >= 4.5]).toEqual([base, "text", true, true]);
      expect([base, "renew", contrastRatio(c.pillText, c.pill) >= 4.5]).toEqual([base, "renew", true]);
    }
    __setSessionForTests({ gym: gym({ brandColor: "#E0CE3A" }) });
    await show();
    const renew = await screen.findByText("Renew plan");
    expect((StyleSheet.flatten(renew.props.style) as { color?: string }).color).toBe(planCardColours("#E0CE3A").pillText);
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

describe("new Home: profile picture and shop", () => {
  it("shows an avatar with a + to add a photo, then the photo once uploaded", async () => {
    routes["POST /member/profile/photo"] = { status: 201, body: { photoUrl: "/api/mobile/v1/files/f1?u=u&g=g&e=1&s=x" } };
    await show();
    // The button works once the member's details have loaded.
    expect(await screen.findByText("Priya Raman")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Add a profile photo"));
    await fireEvent.press(await screen.findByText("Choose from library"));
    await waitFor(() => expect(sent.some((r) => r.key === "POST /member/profile/photo")).toBe(true));
  });

  it("a member with a photo sees it, labelled, and can change it", async () => {
    routes["GET /member/membership"] = { body: { member: { name: "Priya Raman", memberNumber: "M-0042", photoUrl: "/api/mobile/v1/files/f1?u=u&g=g&e=1&s=x", gender: "FEMALE" }, current: null, upcoming: [], past: [], renewal: null, rules: { bookingDaysAhead: 7, cancelHoursBefore: 2 } } };
    await show();
    expect(await screen.findByLabelText("Change profile photo")).toBeTruthy();
  });

  it("picks the default picture from gender, and the member can set it", async () => {
    routes["PUT /member/profile/gender"] = { body: { gender: "MALE" } };
    await show();
    expect(await screen.findByTestId("avatar-neutral")).toBeTruthy();
    expect(await screen.findByText("Priya Raman")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Add a profile photo"));
    await fireEvent.press(await screen.findByRole("button", { name: "Male" }));
    await waitFor(() => expect(sent.find((r) => r.key === "PUT /member/profile/gender")?.body).toBe(JSON.stringify({ gender: "MALE" })));
  });

  it("shows the gender avatar when there's no photo", async () => {
    routes["GET /member/membership"] = { body: { member: { name: "Priya Raman", memberNumber: "M-0042", photoUrl: null, gender: "FEMALE" }, current: null, upcoming: [], past: [], renewal: null, rules: { bookingDaysAhead: 7, cancelHoursBefore: 2 } } };
    await show();
    expect(await screen.findByTestId("avatar-female")).toBeTruthy();
  });

  it("lists shop products on Home, adds to the cart, and opens the full shop", async () => {
    await show();
    expect(await screen.findByText("Protein bar")).toBeTruthy();
    expect(screen.getByText("Whey Protein")).toBeTruthy();
    expect(screen.getByText("₹99.00")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Add Protein bar"));
    expect(await screen.findByLabelText("Cart, 1 item")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Gym shop" }));
    expect(mockPush).toHaveBeenCalledWith("/shop");
  });

  it("hides the products when the shop has none, and when the gym has no shop", async () => {
    routes["GET /member/shop/products"] = { body: { products: [] } };
    const { unmount } = await show();
    expect(await screen.findByLabelText("18 days left")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Gym shop" })).toBeNull();
    await unmount();
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Priya Raman" }, gym: gym({ shop: false }) });
    baseRoutes();
    sent.length = 0;
    await show();
    expect(await screen.findByLabelText("18 days left")).toBeTruthy();
    expect(screen.queryByText("Protein bar")).toBeNull();
    expect(sent.some((r) => r.key === "GET /member/shop/products")).toBe(false);
  });
});

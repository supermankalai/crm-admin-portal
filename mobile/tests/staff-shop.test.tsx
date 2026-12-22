import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import MoreScreen from "@/app/(app)/more/index";
import ShopOrdersScreen from "@/app/(app)/more/shop-orders";
import ShopProductsScreen from "@/app/(app)/more/shop-products/index";
import { __resetSessionForTests, __setSessionForTests } from "@/lib/session";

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

const staffGym = (role: "FRONT_DESK" | "OWNER", permissions: string[]) => ({ shop: true, slug: "gym-a", name: "Gym A", brandColor: "#ea580c", logoUrl: null, timezone: "Asia/Kolkata", currency: "INR", role, permissions, access: { writable: true, reason: null, isTrial: false, endsAt: null } });

const order = (status: "PLACED" | "READY") => ({
  id: "o1", number: 1001, status, note: null, totalMinor: 9900, currency: "INR", placedAt: "2026-12-22T10:00:00.000Z", readyAt: status === "READY" ? "2026-12-22T11:00:00.000Z" : null, collectedAt: null, cancelledAt: null, cancelledBy: null, cancelReason: null,
  member: { id: "m1", name: "Alex Kumar" }, items: [{ name: "Protein bar", option: null, unitPriceMinor: 9900, quantity: 1, lineTotalMinor: 9900 }],
});
const counts = { PLACED: 1, READY: 1, COLLECTED: 0, CANCELLED: 0 };

type Call = { method: string; path: string; query: string; body: unknown };
let calls: Call[] = [];
let routes: Record<string, unknown> = {};
function mockApi() {
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    const [path, query = ""] = url.replace("https://api.test/api/mobile/v1", "").split("?");
    const method = init?.method ?? "GET";
    calls.push({ method, path, query, body: init?.body ? JSON.parse(String(init.body)) : null });
    const body = routes[`${method} ${path}`];
    const status = body === undefined ? 404 : 200;
    return { status, ok: status < 400, json: async () => body ?? { error: { code: "not_found", message: "Not found" } } };
  }) as unknown as typeof fetch;
}

async function show(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

beforeEach(() => {
  mockPush.mockClear();
  calls = [];
  routes = {};
  __resetSessionForTests();
  mockApi();
});

describe("staff More menu", () => {
  it("shows Shop orders to the front desk but not Products", async () => {
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Desk" }, gym: staffGym("FRONT_DESK", ["shop.orders"]) });
    routes["GET /me"] = { user: { id: "u", name: "Desk", email: null, phone: null, isSuperAdmin: false }, gyms: [] };
    routes["GET /notifications"] = { items: [], nextCursor: null, unread: 0 };
    await show(<MoreScreen />);
    expect(await screen.findByText("Desk")).toBeTruthy();
    expect(screen.getByText("Shop orders")).toBeTruthy();
    expect(screen.queryByText("Products")).toBeNull();
  });
});

describe("shop orders", () => {
  beforeEach(() => __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Desk" }, gym: staffGym("FRONT_DESK", ["shop.orders"]) }));

  it("marks a placed order ready", async () => {
    routes["GET /staff/shop/orders"] = { orders: [order("PLACED")], counts };
    routes["POST /staff/shop/orders/o1/ready"] = order("READY");
    await show(<ShopOrdersScreen />);
    await fireEvent.press(await screen.findByLabelText("Mark ready: order #1001"));
    await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.path === "/staff/shop/orders/o1/ready")).toBe(true));
  });

  it("records the payment method chosen when the member collects", async () => {
    routes["GET /staff/shop/orders"] = { orders: [order("READY")], counts };
    routes["POST /staff/shop/orders/o1/collect"] = { ...order("READY"), status: "COLLECTED" };
    await show(<ShopOrdersScreen />);
    await fireEvent.press(await screen.findByLabelText("Ready"));
    await fireEvent.press(await screen.findByLabelText("Collected: order #1001"));
    await fireEvent.press(await screen.findByLabelText("Card"));
    await fireEvent.press(screen.getByLabelText("Mark collected"));
    await waitFor(() => expect(calls.find((c) => c.method === "POST" && c.path === "/staff/shop/orders/o1/collect")?.body).toEqual({ method: "CARD" }));
  });
});

describe("shop products", () => {
  it("switches a product out of stock", async () => {
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Owner" }, gym: staffGym("OWNER", ["shop.orders", "shop.manage"]) });
    routes["GET /staff/shop/products"] = { products: [{ id: "p1", name: "Whey Protein", description: null, category: "SUPPLEMENTS", priceMinor: 249900, currency: "INR", options: [], inStock: true, photoUrl: null, isVisible: true, sortOrder: 0 }] };
    routes["PATCH /staff/shop/products/p1"] = { ok: true };
    await show(<ShopProductsScreen />);
    await fireEvent(await screen.findByLabelText("In stock: Whey Protein"), "valueChange", false);
    await waitFor(() => expect(calls.find((c) => c.method === "PATCH" && c.path === "/staff/shop/products/p1")?.body).toEqual({ inStock: false }));
  });
});

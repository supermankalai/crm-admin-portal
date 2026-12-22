import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import MoreScreen from "@/app/(app)/more/index";
import CartScreen from "@/app/(app)/more/shop/cart";
import ShopScreen from "@/app/(app)/more/shop/index";
import OrderScreen from "@/app/(app)/more/shop/orders/[orderId]";
import { __resetCartForTests } from "@/lib/cart";
import { __resetSessionForTests, __setSessionForTests, signOutLocal } from "@/lib/session";

const mockPush = jest.fn();
const mockReplace = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (fn: () => void) => fn(),
}));
jest.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: { children: unknown }) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("expo-image", () => ({ Image: () => null }));

const gym = (shop?: boolean, shopOrders?: boolean) => ({ shop, shopOrders, slug: "gym-a", name: "Gym A", brandColor: "#ea580c", logoUrl: null, timezone: "Asia/Kolkata", currency: "INR", role: "MEMBER" as const, permissions: [], access: { writable: true, reason: null, isTrial: false, endsAt: null } });

const whey = { id: "p1", name: "Whey Protein", description: null, category: "SUPPLEMENTS", priceMinor: 249900, currency: "INR", options: ["Chocolate", "Vanilla"], inStock: true, photoUrl: null };
const bar = { id: "p2", name: "Protein bar", description: null, category: "DRINKS_SNACKS", priceMinor: 9900, currency: "INR", options: [], inStock: true, photoUrl: null };
const order = (status: string) => ({
  id: "o1", number: 1001, status, note: null, totalMinor: 9900, currency: "INR", placedAt: "2026-12-22T10:00:00.000Z", readyAt: null, collectedAt: null, cancelledAt: null, cancelledBy: null, cancelReason: null,
  member: { id: "m1", name: "Alex" }, items: [{ name: "Protein bar", option: null, unitPriceMinor: 9900, quantity: 1, lineTotalMinor: 9900 }],
});

type Reply = { status?: number; body: unknown };
let routes: Record<string, Reply | ((init?: RequestInit) => Reply)> = {};
function mockApi() {
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    const path = url.replace("https://api.test/api/mobile/v1", "").split("?")[0];
    const key = `${init?.method ?? "GET"} ${path}`;
    const r = routes[key];
    const reply = typeof r === "function" ? r(init) : (r ?? { status: 404, body: { error: { code: "not_found", message: `no mock for ${key}` } } });
    const status = reply.status ?? 200;
    return { status, ok: status < 400, json: async () => reply.body };
  }) as unknown as typeof fetch;
}

async function show(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

beforeEach(async () => {
  mockPush.mockClear();
  mockReplace.mockClear();
  mockParams = {};
  routes = {};
  await AsyncStorage.clear();
  __resetCartForTests();
  __resetSessionForTests();
  __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Alex" }, gym: gym(true) });
  mockApi();
});

describe("member More menu", () => {
  it("shows the gym shop only when the gym has one", async () => {
    routes["GET /me"] = { body: { user: { id: "u", name: "Alex", email: null, phone: null, isSuperAdmin: false }, gyms: [] } };
    routes["GET /notifications"] = { body: { items: [], nextCursor: null, unread: 0 } };
    const { unmount } = await show(<MoreScreen />);
    expect(await screen.findByText("Alex")).toBeTruthy();
    expect(screen.getByText("Gym shop")).toBeTruthy();
    expect(screen.getByText("My orders")).toBeTruthy();
    await unmount();
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Alex" }, gym: gym(false) });
    await show(<MoreScreen />);
    expect(await screen.findByText("Alex")).toBeTruthy();
    expect(screen.queryByText("Gym shop")).toBeNull();
  });

  it("keeps My orders when the gym has the shop but nothing on show", async () => {
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Alex" }, gym: gym(false, true) });
    routes["GET /me"] = { body: { user: { id: "u", name: "Alex", email: null, phone: null, isSuperAdmin: false }, gyms: [] } };
    routes["GET /notifications"] = { body: { items: [], nextCursor: null, unread: 0 } };
    await show(<MoreScreen />);
    expect(await screen.findByText("Alex")).toBeTruthy();
    expect(screen.getByText("My orders")).toBeTruthy();
    expect(screen.queryByText("Gym shop")).toBeNull();
  });
});

describe("signing out", () => {
  it("empties the cart on this phone", async () => {
    await AsyncStorage.setItem("cart:gym-a", JSON.stringify([{ productId: "p2", option: null, quantity: 1 }]));
    // beforeEach's session reset drops every sign-out hook; load the cart module again so it registers, as at app start.
    let signOut: typeof signOutLocal = signOutLocal;
    jest.isolateModules(() => {
      require("@/lib/cart");
      signOut = require("@/lib/session").signOutLocal;
    });
    await signOut("logout");
    expect(await AsyncStorage.getItem("cart:gym-a")).toBeNull();
  });
});

describe("gym shop", () => {
  it("asks for an option before adding a product that has options", async () => {
    routes["GET /member/shop/products"] = { body: { products: [whey, bar] } };
    await show(<ShopScreen />);
    await fireEvent.press(await screen.findByLabelText("Add Whey Protein"));
    expect(await screen.findByText("Choose a flavour or size")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Vanilla"));
    expect(await screen.findByLabelText("Cart, 1 item")).toBeTruthy();
    expect(JSON.parse((await AsyncStorage.getItem("cart:gym-a"))!)).toEqual([{ productId: "p1", option: "Vanilla", quantity: 1 }]);
  });

  it("shows the server's problem in the cart and blocks ordering until it's removed", async () => {
    await AsyncStorage.setItem("cart:gym-a", JSON.stringify([{ productId: "p2", option: null, quantity: 1 }, { productId: "p1", option: "Chocolate", quantity: 2 }]));
    routes["POST /member/shop/cart/check"] = (init) => {
      const lines = JSON.parse(String(init?.body)).lines as { productId: string; option: string | null; quantity: number }[];
      return {
        body: {
          lines: lines.map((l) => (l.productId === "p1" ? { ...l, name: "Whey Protein", unitPriceMinor: 249900, problem: "out_of_stock" } : { ...l, name: "Protein bar", unitPriceMinor: 9900, problem: null })),
          totalMinor: 9900,
        },
      };
    };
    await show(<CartScreen />);
    expect(await screen.findByText("Out of stock")).toBeTruthy();
    expect(screen.getByLabelText("Place order").props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByLabelText("Remove Whey Protein"));
    await waitFor(() => expect(screen.queryByText("Out of stock")).toBeNull());
    expect(screen.getByLabelText("Place order").props.accessibilityState.disabled).toBe(false);
  });

  it("places the order, empties the cart and opens the order", async () => {
    await AsyncStorage.setItem("cart:gym-a", JSON.stringify([{ productId: "p2", option: null, quantity: 1 }]));
    routes["POST /member/shop/cart/check"] = { body: { lines: [{ productId: "p2", option: null, quantity: 1, name: "Protein bar", unitPriceMinor: 9900, problem: null }], totalMinor: 9900 } };
    let sent: unknown = null;
    routes["POST /member/shop/orders"] = (init) => {
      sent = JSON.parse(String(init?.body));
      return { status: 201, body: order("PLACED") };
    };
    await show(<CartScreen />);
    expect(await screen.findByText("Collect at the front desk")).toBeTruthy();
    expect(screen.getByText("Pay when you collect: cash, UPI or card")).toBeTruthy();
    await fireEvent.press(await screen.findByLabelText("Place order"));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/more/shop/orders/o1"));
    expect(sent).toEqual({ lines: [{ productId: "p2", option: null, quantity: 1 }], note: "" });
    expect(JSON.parse((await AsyncStorage.getItem("cart:gym-a")) ?? "[]")).toEqual([]);
  });
});

describe("order details", () => {
  it("offers Cancel while the order is placed", async () => {
    mockParams = { orderId: "o1" };
    routes["GET /member/shop/orders/o1"] = { body: order("PLACED") };
    await show(<OrderScreen />);
    expect(await screen.findByText("Order #1001")).toBeTruthy();
    expect(screen.getByLabelText("Cancel order")).toBeTruthy();
  });

  it("hides Cancel once the order is ready", async () => {
    mockParams = { orderId: "o1" };
    routes["GET /member/shop/orders/o1"] = { body: { ...order("READY"), readyAt: "2026-12-22T11:00:00.000Z" } };
    await show(<OrderScreen />);
    expect(await screen.findByText("Order #1001")).toBeTruthy();
    expect(screen.getAllByText("Ready to collect").length).toBeGreaterThan(0);
    expect(screen.queryByLabelText("Cancel order")).toBeNull();
  });
});

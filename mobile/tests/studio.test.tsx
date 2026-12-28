import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { Alert } from "react-native";
import HomeScreen from "@/app/(app)/home";
import StudioScreen from "@/app/(app)/more/studio/index";
import { __resetCartForTests } from "@/lib/cart";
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
const mockUseVideoPlayer = jest.fn((..._args: unknown[]) => ({}));
jest.mock("expo-video", () => ({ useVideoPlayer: (...args: unknown[]) => mockUseVideoPlayer(...args), VideoView: () => null }));

const gym = (over: Record<string, unknown> = {}) => ({
  shop: false, shopOrders: false, studio: true, phone: "+91 98765 43210", address: "12 MG Road, Chennai",
  slug: "gym-a", name: "Kalai Fitness", brandColor: "#ea580c", logoUrl: null, timezone: "Asia/Kolkata", currency: "INR", role: "MEMBER" as const, permissions: [], access: { writable: true, reason: null, isTrial: false, endsAt: null },
  ...over,
});

const clip = (id: string, set: "MEN" | "WOMEN", group: string, name: string, free: boolean, locked: boolean) => ({ id, set, group, name, durationMs: 6000, free, locked, thumbUrl: `/api/studio/thumbs/${id}` });
const catalog = (unlocked: boolean) => ({
  unlocked,
  until: unlocked ? "2027-06-12" : null,
  planName: unlocked ? "6-Month" : null,
  gymName: "Kalai Fitness",
  clips: [
    clip("c1", "MEN", "CHEST", "Barbell Bench Press", true, false),
    clip("c2", "MEN", "CHEST", "Chest Dips", false, !unlocked),
    clip("c3", "WOMEN", "CHEST", "Push-up", true, false),
    clip("c4", "WOMEN", "MIX", "Corkscrew Pilates", false, !unlocked),
  ],
});

type Reply = { status?: number; body: unknown };
let routes: Record<string, Reply> = {};
const calls: string[] = [];
function mockApi() {
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    const path = url.replace("https://api.test/api/mobile/v1", "").split("?")[0];
    const key = `${init?.method ?? "GET"} ${path}`;
    calls.push(key);
    const reply = routes[key] ?? { status: 404, body: { error: { code: "not_found", message: `no mock for ${key}` } } };
    const status = reply.status ?? 200;
    return { status, ok: status < 400, json: async () => reply.body };
  }) as unknown as typeof fetch;
}

async function show(ui: React.ReactElement = <StudioScreen />) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

beforeEach(async () => {
  mockPush.mockClear();
  mockParams = {};
  calls.length = 0;
  await AsyncStorage.clear();
  __resetCartForTests();
  __resetSessionForTests();
  __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Priya Raman" }, gym: gym() });
  routes = {
    "GET /member/studio": { body: catalog(false) },
    "POST /member/studio/clips/c1/play": { status: 201, body: { url: "/api/mobile/v1/studio/clips/c1/video?u=u&g=g&e=1&s=x" } },
    "GET /member/online-pay/plans": { body: { available: false, testMode: false, plans: [] } },
    "GET /member/home/summary": { body: { planName: "Monthly", state: "active", daysLeft: 18, visitsThisMonth: 4, nextClass: null } },
    "GET /member/home/banners": { body: { banners: [] } },
    "GET /announcements": { body: { items: [] } },
    "GET /notifications": { body: { items: [], nextCursor: null, unread: 0 } },
    "GET /member/progress": { body: { entries: [], photos: [] } },
    "GET /member/attendance": { body: { items: [], nextCursor: null } },
  };
  mockApi();
});

describe("GymPilot Studio", () => {
  it("shows the unlocked banner and no locks", async () => {
    routes["GET /member/studio"] = { body: catalog(true) };
    await show();
    expect(await screen.findByText("Unlocked by your 6-Month plan · until 12 Jun 2027")).toBeTruthy();
    expect(screen.queryByLabelText(/, locked$/)).toBeNull();
    expect(screen.queryByText("Free")).toBeNull();
  });

  it("offers the upgrade from a locked clip", async () => {
    await show();
    expect(await screen.findByText("1 free video in each group. Get them all with a longer plan.")).toBeTruthy();
    expect(screen.getByText("Free")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Chest Dips, locked"));
    expect(await screen.findByText("Included with longer plans at Kalai Fitness")).toBeTruthy();
    await fireEvent.press(screen.getAllByRole("button", { name: "Upgrade my gym plan" }).at(-1)!);
    expect(await screen.findByText("Renew your plan")).toBeTruthy();
  });

  it("switches between the men's and women's videos", async () => {
    await show();
    expect(await screen.findByText("Chest (2)")).toBeTruthy();
    expect(screen.queryByText("Mix (1)")).toBeNull();
    expect(screen.queryByLabelText("Push-up, free")).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "Women" }));
    expect(await screen.findByText("Mix (1)")).toBeTruthy();
    expect(screen.getByText("Chest (1)")).toBeTruthy();
    expect(screen.getByLabelText("Push-up, free")).toBeTruthy();
    expect(await AsyncStorage.getItem("studio.set")).toBe("WOMEN");
  });

  it("plays a clip in the full-screen player", async () => {
    await show();
    await fireEvent.press(await screen.findByLabelText("Barbell Bench Press, free"));
    expect(await screen.findByLabelText("Close video")).toBeTruthy();
    expect(screen.getAllByText("Barbell Bench Press").length).toBeGreaterThan(1);
    expect(calls).toContain("POST /member/studio/clips/c1/play");
  });

  it("caches the clip so looping never refetches the short-lived link", async () => {
    await show();
    await fireEvent.press(await screen.findByLabelText("Barbell Bench Press, free"));
    await screen.findByLabelText("Close video");
    expect(mockUseVideoPlayer).toHaveBeenCalledWith(expect.objectContaining({ uri: expect.stringContaining("/studio/clips/c1/video"), useCaching: true }), expect.any(Function));
  });

  it("says so when a video can't start", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => undefined);
    routes["POST /member/studio/clips/c1/play"] = { status: 500, body: { error: { code: "internal", message: "boom" } } };
    await show();
    await fireEvent.press(await screen.findByLabelText("Barbell Bench Press, free"));
    await new Promise((r) => setTimeout(r, 0));
    expect(alert).toHaveBeenCalledWith("That video didn't load", expect.any(String));
    alert.mockRestore();
  });

  it("starts one play for a double tap", async () => {
    // Hold the play request open so the second tap lands while the first is still starting.
    const reply = global.fetch as (url: string, init?: RequestInit) => Promise<unknown>;
    let release: () => void = () => undefined;
    let plays = 0;
    global.fetch = jest.fn((url: string, init?: RequestInit) => {
      if (!url.endsWith("/play")) return reply(url, init);
      plays += 1;
      return new Promise((resolve) => {
        release = () => resolve(reply(url, init));
      });
    }) as unknown as typeof fetch;
    await show();
    const tile = await screen.findByLabelText("Barbell Bench Press, free");
    await fireEvent.press(tile);
    await fireEvent.press(tile);
    release();
    await screen.findByLabelText("Close video");
    expect(plays).toBe(1);
  });

  it("shows the locked sheet when the server says the clip is locked", async () => {
    routes["GET /member/studio"] = { body: catalog(true) };
    routes["POST /member/studio/clips/c2/play"] = { status: 403, body: { error: { code: "studio_locked", message: "Included with longer plans at Kalai Fitness." } } };
    await show();
    await fireEvent.press(await screen.findByLabelText("Chest Dips"));
    expect(await screen.findByText("Included with longer plans at Kalai Fitness")).toBeTruthy();
  });
});

describe("Home Studio row", () => {
  it("shows the row when the gym has Studio", async () => {
    await show(<HomeScreen />);
    await fireEvent.press(await screen.findByLabelText(/^GymPilot Studio/));
    // With the More menu underneath, so the More tab doesn't get stuck on Studio.
    expect(mockPush).toHaveBeenCalledWith("/more/studio", { withAnchor: true });
    expect(await screen.findByText("4 exercise videos")).toBeTruthy();
    expect(screen.getByText("Free with longer plans")).toBeTruthy();
  });

  it("is a light card, not a black block (the app is light only)", async () => {
    await show(<HomeScreen />);
    const card = await screen.findByTestId("studio-card");
    // NativeWind doesn't compile classes under jest, so check the classes themselves.
    const classes = String(card.props.className ?? "");
    expect(classes).toMatch(/\bbg-amber-100\b/);
    expect(classes).not.toMatch(/bg-zinc-9\d\d|bg-black/);
  });

  it("hides the row when the gym doesn't", async () => {
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Priya Raman" }, gym: gym({ studio: false }) });
    await show(<HomeScreen />);
    expect(await screen.findByText("18 days left")).toBeTruthy();
    expect(screen.queryByLabelText(/^GymPilot Studio/)).toBeNull();
  });
});

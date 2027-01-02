import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { Share } from "react-native";
import DietCheckScreen from "@/app/(app)/clients/diet-check";
import DietToday from "@/app/(app)/diet";
import MealScreen from "@/app/(app)/diet/meal";
import ShoppingScreen from "@/app/(app)/diet/shopping";
import { __resetMotionForTests } from "@/components/motion";
import { checkNote, followTone, mealState, ringFraction, shoppingText } from "@/lib/diet";
import type { DietCheckRow, DietMeal, ShoppingList } from "@/lib/diet-queries";
import { __resetSessionForTests, __setSessionForTests } from "@/lib/session";
import { quickActionsFor } from "@/nav/quick-actions";
import { routesFor } from "@/nav/tabs";

const mockPush = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn(), setParams: jest.fn() }),
  useLocalSearchParams: () => mockParams,
  Stack: { Screen: () => null },
}));
jest.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: { children: unknown }) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("expo-screen-capture", () => ({ usePreventScreenCapture: () => {} }));
jest.mock("expo-image-picker", () => ({}));

const gym = (role: "MEMBER" | "TRAINER") => ({
  slug: "gym-a", name: "Iron Temple", brandColor: "#ea580c", logoUrl: null, timezone: "Asia/Kolkata", currency: "INR", role,
  permissions: role === "TRAINER" ? ["workouts.manage"] : [], shop: false, studio: false, followUps: false,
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
    sent.push({ key, body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined });
    const reply = routes[key] ?? { status: 404, body: { error: { code: "not_found", message: `no mock for ${key}` } } };
    const status = reply.status ?? 200;
    return { status, ok: status < 400, json: async () => reply.body };
  }) as unknown as typeof fetch;
}

async function show(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return await render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

const food = (id: string, name: string, kcal: number, category = "BREAKFAST") => ({
  id, name, category, foodType: "VEG", portion: "1 plate", kcal, proteinDg: 80, carbsDg: 300, fatDg: 50, photoUrl: `/foods/${id}.jpg`,
});
const breakfast: DietMeal = {
  id: "m1", dayType: "WORKOUT", name: "Breakfast", atMinute: 480,
  items: [
    { qtyTenths: 10, isSwap: false, food: food("idli", "Idli", 200) },
    { qtyTenths: 10, isSwap: true, food: food("dosa", "Dosa", 250) },
  ] as DietMeal["items"],
  log: null,
};
const lunch: DietMeal = { ...breakfast, id: "m2", name: "Lunch", atMinute: 810, items: [{ qtyTenths: 10, isSwap: false, food: food("dal", "Dal", 180, "PROTEIN") }] as DietMeal["items"], log: { status: "AS_PLANNED", swapFoodId: null, photoUrl: null } };
const DAY = {
  plan: { id: "p1", title: "Fat loss veg", goal: "FAT_LOSS", foodType: "VEG", trainer: "Arun", notes: "Don't skip the sprouts.", hasRestDay: false, reviewOn: null },
  date: "2027-01-02", today: "2027-01-02", dayType: "WORKOUT",
  targets: { kcal: 1800, protein: 100, carbs: 200, fat: 50 },
  planned: { kcal: 380, protein: 16, carbs: 60, fat: 10 },
  eaten: { kcal: 180, protein: 8, carbs: 30, fat: 5 },
  water: { glasses: 5, goal: 12 },
  meals: [breakfast, lunch],
  week: { pct: 76, followed: 13, counted: 17 },
};

beforeEach(() => {
  mockPush.mockClear();
  mockParams = {};
  __resetMotionForTests();
  __resetSessionForTests();
  __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Priya" }, gym: gym("MEMBER") });
  routes = {};
  mockApi();
});
afterEach(() => jest.restoreAllMocks());

describe("diet helpers", () => {
  it("reads a meal's state and fills the ring up to full", () => {
    expect(mealState(breakfast)).toBe("open");
    expect(mealState(lunch)).toBe("done");
    expect(mealState({ ...lunch, log: { status: "SKIPPED", swapFoodId: null, photoUrl: null } })).toBe("skipped");
    expect(ringFraction(900, 1800)).toBe(0.5);
    expect(ringFraction(2400, 1800)).toBe(1);
    expect(ringFraction(100, 0)).toBe(0);
  });

  it("describes a client in Diet check", () => {
    const row: DietCheckRow = { memberId: "a", name: "Karthik", planId: "p", planTitle: "T", pct: 22, followed: 2, counted: 9, mostMissed: { name: "Breakfast", times: 4 }, lastLoggedAt: "2027-01-01T04:00:00.000Z" };
    expect(checkNote(row)).toBe("Misses Breakfast most (4×)");
    expect(checkNote({ ...row, lastLoggedAt: null })).toBe("Nothing ticked this week");
    expect(checkNote({ ...row, followed: 9 })).toBe("Every meal followed");
    expect(checkNote({ ...row, pct: null })).toBe("No meals due yet this week");
    expect([followTone(22), followTone(60), followTone(90), followTone(null)]).toEqual(["red", "amber", "green", "zinc"]);
  });

  it("writes what's left of the shopping list as text", () => {
    const list = { plan: { id: "p", title: "Fat loss veg" }, days: 3, from: "2027-01-02", groups: [{ category: "BREAKFAST", label: "Breakfast", rows: [{ food: food("idli", "Idli", 200), tenths: 30, label: "3 × 1 plate" }, { food: food("oats", "Oats", 150), tenths: 30, label: "3 × 1 plate" }] }] } as ShoppingList;
    expect(shoppingText(list, new Set(["oats"]))).toBe("Shopping list: Fat loss veg (next 3 days)\n\nBreakfast\n- Idli: 3 × 1 plate");
  });

  it("gives members Today's diet and trainers Diet check", () => {
    expect(routesFor("MEMBER")).toContain("diet");
    expect(routesFor("TRAINER")).not.toContain("diet");
    const member = quickActionsFor({ ...gym("MEMBER"), role: "MEMBER" }, {});
    expect(member.find((a) => a.key === "diet")?.to).toEqual({ kind: "route", href: "/diet" });
    const trainer = quickActionsFor({ ...gym("TRAINER"), role: "TRAINER" }, {});
    expect(trainer.find((a) => a.key === "dietCheck")?.to).toEqual({ kind: "route", href: "/clients/diet-check" });
  });
});

describe("Today's diet", () => {
  it("shows the day and ticks a meal as planned", async () => {
    routes["GET /member/diet"] = { body: DAY };
    routes["POST /member/diet/meals"] = { body: { ok: true } };
    await show(<DietToday />);
    expect(await screen.findByText("Meals · 1 of 2 ticked")).toBeTruthy();
    expect(screen.getByLabelText("180 of 1800 calories eaten")).toBeTruthy();
    expect(screen.getByText("76% followed")).toBeTruthy();
    expect(screen.getByText("Don't skip the sprouts.")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Ate Breakfast as planned" }));
    await waitFor(() => expect(sent.some((s) => s.key === "POST /member/diet/meals")).toBe(true));
    expect(sent.find((s) => s.key === "POST /member/diet/meals")?.body).toEqual({ mealId: "m1", onDate: "2027-01-02", status: "AS_PLANNED", swapFoodId: null });

    await fireEvent.press(screen.getByRole("button", { name: /^Breakfast, 8:00 AM/ }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/diet/meal", params: { mealId: "m1" } });
  });

  it("adds a glass of water", async () => {
    routes["GET /member/diet"] = { body: DAY };
    routes["PUT /member/diet/water"] = { body: { ok: true } };
    await show(<DietToday />);
    await fireEvent.press(await screen.findByRole("button", { name: "Add a glass of water" }));
    await waitFor(() => expect(sent.find((s) => s.key === "PUT /member/diet/water")?.body).toEqual({ onDate: "2027-01-02", glasses: 6 }));
  });

  it("keeps the water buttons off until the day has reloaded, so a quick second tap can't send an old count", async () => {
    routes["GET /member/diet"] = { body: DAY };
    routes["PUT /member/diet/water"] = { body: { ok: true } };
    await show(<DietToday />);
    const add = await screen.findByRole("button", { name: "Add a glass of water" });
    // The reload after saving is held until the end of the test.
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    const fetch0 = global.fetch as jest.Mock;
    global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "GET") await held;
      return fetch0(url, init);
    }) as unknown as typeof fetch;
    await fireEvent.press(add);
    await waitFor(() => expect(sent.filter((s) => s.key === "PUT /member/diet/water")).toHaveLength(1));
    expect(screen.getByRole("button", { name: "Add a glass of water" }).props.accessibilityState.disabled).toBe(true);
    release();
    await waitFor(() => expect(screen.getByRole("button", { name: "Add a glass of water" }).props.accessibilityState.disabled).toBe(false));
  });

  it("says when there is no plan", async () => {
    routes["GET /member/diet"] = { body: { plan: null } };
    await show(<DietToday />);
    expect(await screen.findByText("No diet plan yet")).toBeTruthy();
  });
});

describe("Meal", () => {
  it("logs a swap the trainer allows", async () => {
    mockParams = { mealId: "m1" };
    routes["GET /member/diet"] = { body: DAY };
    routes["POST /member/diet/meals"] = { body: { ok: true } };
    await show(<MealScreen />);
    await fireEvent.press(await screen.findByRole("radio", { name: /^Dosa/ }));
    await fireEvent.press(screen.getByRole("button", { name: "I ate the swap" }));
    await waitFor(() => expect(sent.find((s) => s.key === "POST /member/diet/meals")?.body).toEqual({ mealId: "m1", onDate: "2027-01-02", status: "SWAPPED", swapFoodId: "dosa" }));
  });

  it("offers untick and a photo once a meal is logged", async () => {
    mockParams = { mealId: "m2" };
    routes["GET /member/diet"] = { body: DAY };
    await show(<MealScreen />);
    expect(await screen.findByRole("button", { name: "Untick" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add photo" })).toBeTruthy();
    expect(screen.getByText("Show your trainer what you ate. Only you, your trainers and the gym's managers can see it.")).toBeTruthy();
  });
});

describe("Shopping list", () => {
  it("ticks foods off and sends what's left", async () => {
    routes["GET /member/diet/shopping"] = {
      body: { plan: { id: "p", title: "Fat loss veg" }, days: 7, from: "2027-01-02", groups: [{ category: "BREAKFAST", label: "Breakfast", rows: [{ food: food("idli", "Idli", 200), tenths: 70, label: "7 × 1 plate" }, { food: food("oats", "Oats", 150), tenths: 35, label: "3.5 × 1 plate" }] }] },
    };
    const shared = jest.spyOn(Share, "share").mockResolvedValue({ action: "sharedAction" });
    await show(<ShoppingScreen />);
    expect(await screen.findByText("2 of 2 left to buy")).toBeTruthy();
    await fireEvent.press(screen.getByRole("checkbox", { name: "Oats, 3.5 × 1 plate" }));
    expect(screen.getByText("1 of 2 left to buy")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "Send list" }));
    expect(shared).toHaveBeenCalledWith({ message: "Shopping list: Fat loss veg (next 7 days)\n\nBreakfast\n- Idli: 7 × 1 plate" });
  });
});

describe("Diet check", () => {
  it("lists clients who need a nudge first", async () => {
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Arun" }, gym: gym("TRAINER") });
    const row = (memberId: string, name: string, pct: number | null) => ({ memberId, name, planId: "p", planTitle: "Fat loss", pct, followed: 1, counted: 4, mostMissed: null, lastLoggedAt: "2027-01-01T04:00:00.000Z" });
    routes["GET /trainer/diet/check"] = { body: { weekStart: "2026-12-28", weekEnd: "2027-01-03", needHelp: 1, rows: [row("a", "Siva", 94), row("b", "Karthik", 22)] } };
    await show(<DietCheckScreen />);
    expect(await screen.findByText("Need a nudge · under 50%")).toBeTruthy();
    const names = screen.getAllByRole("button").map((b) => b.props.accessibilityLabel as string);
    expect(names.findIndex((n) => n.startsWith("Karthik"))).toBeLessThan(names.findIndex((n) => n.startsWith("Siva")));
    await fireEvent.press(screen.getByRole("button", { name: /^Karthik/ }));
    expect(mockPush).toHaveBeenCalledWith({ pathname: "/clients/[memberId]", params: { memberId: "b" } });
  });
});

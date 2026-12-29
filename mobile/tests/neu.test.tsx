import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react-native";
import { StyleSheet, Text } from "react-native";
import ScheduleTab from "@/app/(app)/schedule";
import { BandButton, BandPill } from "@/components/band-header";
import { StatGrid } from "@/components/blocks";
import { NeuSurface, Well } from "@/components/neu";
import { Screen } from "@/components/screen";
import { Card } from "@/components/ui";
import { upNext, upNextWhen } from "@/lib/fitness";
import { __resetSessionForTests, __setSessionForTests } from "@/lib/session";
import { applyTheme } from "@/lib/theme";
import { NEU, TOKENS } from "@/lib/tokens";

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  useFocusEffect: (fn: () => void) => fn(),
}));
jest.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: { children: unknown }) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

/**
 * The Home screens (Dashboard, the trainer's Schedule, member Home) sit on a soft surface: cards
 * and buttons are raised from the page colour, wells and bars are pressed into it. Other screens
 * keep their flat cards.
 */
const gym = { shop: false, slug: "gym-a", name: "Gym A", brandColor: "#ea580c", logoUrl: null, timezone: "Asia/Kolkata", currency: "INR", role: "TRAINER" as const, permissions: [], access: { writable: true, reason: null, isTrial: false, endsAt: null }, appAccess: { allowed: true } };

const flat = (el: { props: { style?: unknown } }) => StyleSheet.flatten(el.props.style as never) as Record<string, unknown>;

beforeEach(() => {
  __resetSessionForTests();
  __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Divya" }, gym, gyms: [gym] } as never);
  applyTheme("dark");
});

describe("soft surface colours", () => {
  it("dark is a soft charcoal, the same behind cards and the tab bar", () => {
    expect(TOKENS.dark.page).toBe("#1C1F26");
    expect(TOKENS.dark.tabbar).toBe(TOKENS.dark.page);
  });

  it("raised has a light edge and a deep shadow; a well is pressed in", () => {
    for (const name of ["dark", "light"] as const) {
      expect(NEU[name].raised.split("),").length).toBe(2);
      expect(NEU[name].inset.startsWith("inset")).toBe(true);
    }
  });
});

describe("soft surface on Home screens", () => {
  it("a card elsewhere keeps its flat hairline look", async () => {
    await render(<Card testID="c"><Text>Plan</Text></Card>);
    const style = flat(screen.getByTestId("c"));
    expect(style.boxShadow).toBeUndefined();
    expect(style.borderColor).toBe(TOKENS.dark.line);
  });

  it("a card on a Home screen is raised from the page colour", async () => {
    await render(
      <NeuSurface>
        <Card testID="c"><Text>Plan</Text></Card>
      </NeuSurface>
    );
    const style = flat(screen.getByTestId("c"));
    expect(style.backgroundColor).toBe(TOKENS.dark.page);
    expect(style.boxShadow).toBe(NEU.dark.raised);
  });

  it("Light uses its own soft shadows", async () => {
    applyTheme("light");
    await render(
      <NeuSurface>
        <Card testID="c"><Text>Plan</Text></Card>
      </NeuSurface>
    );
    const style = flat(screen.getByTestId("c"));
    expect(style.backgroundColor).toBe(TOKENS.light.page);
    expect(style.boxShadow).toBe(NEU.light.raised);
  });

  it("numbers sit on their own raised tiles", async () => {
    await render(
      <NeuSurface>
        <StatGrid cells={[{ icon: "people-outline", value: "6", label: "New this month" }, { icon: "hourglass-outline", value: "3", label: "Expiring in 7 days" }, { icon: "wallet-outline", value: "2", label: "Dues pending" }]} />
      </NeuSurface>
    );
    const tiles = screen.getAllByTestId("stat-tile");
    expect(tiles).toHaveLength(3);
    for (const tile of tiles) expect(flat(tile).boxShadow).toBe(NEU.dark.raised);
    expect(screen.getByLabelText("3 Expiring in 7 days")).toBeTruthy();
  });

  it("wells and header pills are pressed in; header buttons are raised", async () => {
    await render(
      <NeuSurface>
        <Well testID="w" className="h-2" />
        <BandPill>Next 7 days</BandPill>
        <BandButton icon="notifications-outline" label="Notifications" onPress={() => {}} />
      </NeuSurface>
    );
    expect(flat(screen.getByTestId("w")).boxShadow).toBe(NEU.dark.inset);
    expect(flat(screen.getByTestId("band-pill")).boxShadow).toBe(NEU.dark.inset);
    expect(flat(screen.getByRole("button", { name: "Notifications" })).boxShadow).toBe(NEU.dark.raisedSmall);
  });

  it("a Screen marked soft gives its content the surface", async () => {
    await render(
      <Screen title="Home" neu>
        <Card testID="c"><Text>Plan</Text></Card>
      </Screen>
    );
    expect(flat(screen.getByTestId("c")).boxShadow).toBe(NEU.dark.raised);
  });
});

/** 11:00 AM in the gym (Asia/Kolkata) on Tue 29 Dec 2026. */
const NOW = new Date("2026-12-29T05:30:00Z").getTime();
const TZ = "Asia/Kolkata";
const shift = { kind: "shift" as const, id: "s1", startsAt: "2026-12-29T05:00:00Z", endsAt: "2026-12-29T08:30:00Z", location: "Floor" };
const hiit = { kind: "class" as const, id: "c1", startsAt: "2026-12-29T05:55:00Z", endsAt: "2026-12-29T06:40:00Z", title: "HIIT Blast", color: "#22c55e", room: "Studio 1", booked: 18, capacity: 20, status: "SCHEDULED", deliveryMode: "IN_PERSON" as const };
const pt = { kind: "pt" as const, id: "p1", startsAt: "2026-12-29T11:00:00Z", endsAt: "2026-12-29T12:00:00Z", member: { id: "m1", name: "Priya" }, focus: "Strength", status: "SCHEDULED", deliveryMode: "IN_PERSON" as const };
const donePt = { ...pt, id: "p0", startsAt: "2026-12-29T03:00:00Z", endsAt: "2026-12-29T04:00:00Z", status: "COMPLETED" };

describe("trainer: up next", () => {
  it("is the next class or PT session that hasn't ended, never a shift or a closed session", () => {
    expect(upNext([shift, donePt, pt, hiit], NOW)?.id).toBe("c1");
    expect(upNext([shift, { ...hiit, status: "CANCELLED" }, pt], NOW)?.id).toBe("p1");
    expect(upNext([shift], NOW)).toBeNull();
  });

  it("says now, in minutes within the hour, then the day and time", () => {
    expect(upNextWhen(hiit, NOW, TZ)).toBe("in 25 min");
    expect(upNextWhen(hiit, new Date("2026-12-29T06:00:00Z").getTime(), TZ)).toBe("Now");
    expect(upNextWhen(pt, NOW, TZ)).toBe("Today, 4:30 pm");
    expect(upNextWhen({ ...pt, startsAt: "2026-12-30T02:30:00Z", endsAt: "2026-12-30T03:30:00Z" }, NOW, TZ)).toBe("Wed, 30 Dec, 8:00 am");
  });

  it("the Schedule leads with the next class, its bookings and a way in", async () => {
    jest.useFakeTimers({ now: NOW, doNotFake: ["nextTick", "setImmediate", "clearImmediate", "setInterval", "clearInterval", "setTimeout", "clearTimeout", "queueMicrotask", "hrtime", "performance", "requestAnimationFrame", "cancelAnimationFrame", "requestIdleCallback", "cancelIdleCallback"] });
    global.fetch = jest.fn(async (url: string) => {
      const ok = url.includes("/trainer/schedule");
      return { status: ok ? 200 : 404, ok, json: async () => (ok ? { from: "2026-12-29", to: "2027-01-04", items: [shift, hiit, pt] } : {}) };
    }) as unknown as typeof fetch;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await render(
      <QueryClientProvider client={client}>
        <ScheduleTab />
      </QueryClientProvider>
    );
    const hero = await screen.findByTestId("up-next");
    expect(screen.getByText("Up next")).toBeTruthy();
    expect(screen.getByLabelText("Up next: HIIT Blast, in 25 min, 18 of 20 booked")).toBeTruthy();
    expect(flat(hero).boxShadow).toBe(NEU.dark.raised);
    expect(screen.getByRole("button", { name: "Open class and attendance" })).toBeTruthy();
    jest.useRealTimers();
  });
});

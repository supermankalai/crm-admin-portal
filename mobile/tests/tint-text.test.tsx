import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import MembershipScreen from "@/app/(app)/card/membership";
import ProgressScreen from "@/app/(app)/progress/index";
import PhotoViewer from "@/app/(app)/progress/photo";
import { contrastRatio } from "@/lib/colors";
import { applyTheme } from "@/lib/theme";
import { TOKENS } from "@/lib/tokens";
import { toneColours } from "@/lib/tones";
import { __resetSessionForTests, __setSessionForTests } from "@/lib/session";

let mockParams: Record<string, string> = {};
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (fn: () => void) => fn(),
}));
jest.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: { children: unknown }) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("expo-image", () => ({ Image: () => null }));
jest.mock("expo-screen-capture", () => ({ usePreventScreenCapture: () => {} }));
jest.mock("expo-image-picker", () => ({}));

const gym = { shop: false, slug: "gym-a", name: "Iron Temple", brandColor: "#ea580c", logoUrl: null, timezone: "Asia/Kolkata", currency: "INR", role: "MEMBER" as const, permissions: [], access: { writable: true, reason: null, isTrial: false, endsAt: null } };

let routes: Record<string, unknown> = {};
function mockApi() {
  global.fetch = jest.fn(async (url: string) => {
    const path = url.replace("https://api.test/api/mobile/v1", "").split("?")[0];
    const body = routes[`GET ${path}`];
    const status = body === undefined ? 404 : 200;
    return { status, ok: status < 400, json: async () => body ?? { error: { code: "not_found", message: "Not found" } } };
  }) as unknown as typeof fetch;
}
async function show(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

/** An rgba(…) colour laid over a solid one, as a solid "#rrggbb". */
function over(rgba: string, base: string): string {
  const [r, g, b, a] = (/rgba\(([^)]+)\)/.exec(rgba)?.[1] ?? "0,0,0,0").split(",").map(Number);
  const n = parseInt(base.slice(1), 16);
  const mix = (c: number, shift: number) => Math.round(c * a + ((n >> shift) & 255) * (1 - a));
  return `#${[mix(r, 16), mix(g, 8), mix(b, 0)].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/** A text element's own inline colour, and its parent's inline background (undefined when only classes colour them). */
type Host = { props: { style?: unknown; className?: string }; parent: Host | null };
const colourOf = (el: Host) => (StyleSheet.flatten(el.props.style as never) as { color?: string } | undefined)?.color;
const backgroundOf = (el: Host) => (StyleSheet.flatten(el.parent?.props.style as never) as { backgroundColor?: string } | undefined)?.backgroundColor;

describe("words on coloured backgrounds stay dark enough to read", () => {
  beforeEach(() => {
    __resetSessionForTests();
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Priya" }, gym });
    routes = {};
    mockApi();
  });
  afterEach(() => jest.restoreAllMocks());

  it("status chips are readable on their soft backgrounds, on cards and on the page", () => {
    for (const theme of ["dark", "light"] as const) {
      const t = TOKENS[theme];
      for (const tone of ["green", "amber", "red", "sky", "zinc", "violet"] as const) {
        const { bg, fg } = toneColours(tone, t);
        for (const under of [t.card, t.page]) {
          const back = bg.startsWith("rgba") ? over(bg, under) : bg;
          expect([theme, tone, under, contrastRatio(fg, back) >= 4.5]).toEqual([theme, tone, under, true]);
        }
      }
    }
  });

  it("membership card: days left, classes left and the freeze line", async () => {
    routes["GET /member/membership"] = {
      member: { name: "Priya Raman", memberNumber: "M-0042", photoUrl: null, gender: null },
      current: { id: "ms1", planName: "Class pack 10", planType: "CLASS_PACK", state: "frozen", startDate: "2026-12-01", endDate: "2027-01-04", daysRemaining: 5, classCreditsRemaining: 3, frozen: { from: "2026-12-20", to: "2026-12-30" }, cancelledAt: null },
      upcoming: [],
      past: [],
      renewal: null,
      rules: { bookingDaysAhead: 7, cancelHoursBefore: 2 },
    };
    await show(<MembershipScreen />);
    // Days left is a status chip: its soft (rgba) background sits on the card.
    const days = (await screen.findByText("5 days left")) as unknown as Host;
    const chip = backgroundOf(days)!;
    expect(contrastRatio(colourOf(days)!, chip.startsWith("rgba") ? over(chip, TOKENS.dark.card) : chip)).toBeGreaterThanOrEqual(4.5);
    // Classes and the freeze line use the theme's ink (NativeWind classes aren't compiled under jest, so check the class), on the card or the subtle freeze box.
    for (const el of [screen.getByText("Classes left: 3"), screen.getByText(/^Frozen: /)] as unknown as Host[]) {
      expect(colourOf(el)).toBeUndefined();
      expect(String(el.props.className)).toMatch(/\btext-ink\b/);
    }
    for (const t of [TOKENS.dark, TOKENS.light]) for (const bg of [t.card, t.subtle]) expect(contrastRatio(t.ink, bg)).toBeGreaterThanOrEqual(4.5);
  });

  const extraReply = (extra: Record<string, unknown>) => ({
    member: { name: "Priya Raman", memberNumber: "M-0042", photoUrl: null, gender: null },
    current: { id: "ms1", planName: "Monthly", planType: "MONTHLY", state: "active", startDate: "2026-12-01", endDate: "2027-02-15", daysRemaining: 45, classCreditsRemaining: null, frozen: null, cancelledAt: null, ...extra },
    upcoming: [], past: [], renewal: null, rules: { bookingDaysAhead: 7, cancelHoursBefore: 2 },
  });
  it("membership card: extra days from an offer or extending are shown", async () => {
    routes["GET /member/membership"] = extraReply({ bonusDays: 46 });
    await show(<MembershipScreen />);
    expect(await screen.findByText("Includes 46 extra days")).toBeTruthy();
  });
  it("membership card: no extra-days line when there are none (or an older server leaves it out)", async () => {
    routes["GET /member/membership"] = extraReply({});
    await show(<MembershipScreen />);
    await screen.findByText("45 days left");
    expect(screen.queryByText(/extra day/)).toBeNull();
  });

  it("photo viewer: Delete photo reads on the black viewer in Light too", async () => {
    mockParams = { id: "p1", takenOn: "2026-12-01" };
    routes["GET /member/progress"] = { entries: [], photos: [{ id: "p1", url: "/p1.jpg", takenOn: "2026-12-01" }] };
    await act(async () => applyTheme("light"));
    try {
      await show(<PhotoViewer />);
      const label = (await screen.findByText("Delete photo")) as unknown as Host;
      const button = screen.getByRole("button", { name: "Delete photo" }) as unknown as Host;
      // What the button draws: its inline colour, or the soft red its class names, over the black viewer.
      const own = (StyleSheet.flatten(button.props.style as never) as { backgroundColor?: string } | undefined)?.backgroundColor;
      const back = own ?? (/\bbg-bad-soft\b/.test(String(button.props.className)) ? TOKENS.light.badSoft : "rgba(0,0,0,0)");
      expect(contrastRatio(colourOf(label)!, back.startsWith("rgba") ? over(back, "#000000") : back)).toBeGreaterThanOrEqual(4.5);
    } finally {
      await act(async () => applyTheme("dark"));
      mockParams = {};
    }
  });

  it("progress numbers: measurement names use the theme's text colours, not coloured tiles", async () => {
    routes["GET /member/progress"] = { entries: [{ id: "e1", recordedOn: "2026-12-01", values: { weightKg: 72 } }, { id: "e2", recordedOn: "2026-12-15", values: { weightKg: 71 } }], photos: [] };
    await show(<ProgressScreen />);
    const labels = (await screen.findAllByText("Weight")) as unknown as Host[];
    expect(labels.length).toBeGreaterThan(0);
    for (const l of labels) {
      // No colour of its own (the class gives ink or muted) and no tinted tile behind it.
      expect((StyleSheet.flatten(l.props.style as never) as { color?: string } | undefined)?.color).toBeUndefined();
      expect((StyleSheet.flatten(l.parent?.props.style as never) as { backgroundColor?: string } | undefined)?.backgroundColor).toBeUndefined();
    }
  });
});

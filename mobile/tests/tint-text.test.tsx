import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import MembershipScreen from "@/app/(app)/card/membership";
import ProgressScreen from "@/app/(app)/progress/index";
import { contrastRatio } from "@/lib/colors";
import { TOPICS } from "@/lib/palette";
import { TOKENS } from "@/lib/tokens";
import { toneColours } from "@/lib/tones";
import { __resetSessionForTests, __setSessionForTests } from "@/lib/session";

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => ({}),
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

/** The colour a text element is drawn in; zinc-700 when it only has the default class colour. */
type Host = { props: { style?: unknown }; parent: Host | null };
const colourOf = (el: Host) => (StyleSheet.flatten(el.props.style as never) as { color?: string } | undefined)?.color ?? "#3f3f46";
const backgroundOf = (el: Host) => (StyleSheet.flatten(el.parent?.props.style as never) as { backgroundColor?: string } | undefined)?.backgroundColor ?? "#ffffff";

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
    const days = (await screen.findByText("5 days left")) as unknown as Host;
    expect(contrastRatio(colourOf(days), backgroundOf(days))).toBeGreaterThanOrEqual(4.5);
    const classes = screen.getByText("Classes left: 3") as unknown as Host;
    expect(contrastRatio(colourOf(classes), "#ffffff")).toBeGreaterThanOrEqual(4.5);
    const freeze = screen.getByText(/^Frozen: /) as unknown as Host;
    expect(contrastRatio(colourOf(freeze), TOPICS.checkins.tint)).toBeGreaterThanOrEqual(4.5);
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

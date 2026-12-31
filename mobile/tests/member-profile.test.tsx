import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react-native";
import MemberProfile from "@/app/(app)/members/[memberId]";
import { __resetSessionForTests, __setSessionForTests } from "@/lib/session";

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true }),
  useLocalSearchParams: () => ({ memberId: "m1" }),
  useFocusEffect: (fn: () => void) => fn(),
}));
jest.mock("react-native-safe-area-context", () => ({
  SafeAreaView: ({ children }: { children: unknown }) => children,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("expo-image", () => ({ Image: () => null }));

const gym = { followUps: false, shop: false, slug: "gym-a", name: "Gym A", brandColor: "#ea580c", logoUrl: null, timezone: "Asia/Kolkata", currency: "INR", role: "OWNER" as const, permissions: [], access: { writable: true, reason: null, isTrial: false, endsAt: null } };

const PROFILE = {
  member: { id: "m1", memberNumber: "M-0042", name: "Kavya Raman", email: null, phone: null, address: null, emergencyContact: null, joinedAt: "2026-06-01T05:30:00.000Z" },
  status: "active",
  memberships: [{ id: "ms1", planName: "Quarterly", state: "active", startDate: "2026-12-01", endDate: "2027-02-28", classCreditsRemaining: null, endReason: null, canUpgrade: false, canTransfer: false }],
  visits: { last30Days: 12, total: 80 },
  recentCheckIns: [],
  payments: null,
  openInvoices: null,
  appAccount: null,
  currency: "INR",
  can: { recordPayment: false, sellMembership: false, inviteToApp: false },
};

let profile: unknown = PROFILE;
function mockApi() {
  global.fetch = jest.fn(async (url: string) => {
    const path = url.replace("https://api.test/api/mobile/v1", "").split("?")[0];
    const body = path === "/staff/members/m1" ? profile : undefined;
    const status = body === undefined ? 404 : 200;
    return { status, ok: status < 400, json: async () => body ?? { error: { code: "not_found", message: "Not found" } } };
  }) as unknown as typeof fetch;
}

async function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemberProfile />
    </QueryClientProvider>,
  );
}

describe("staff member page", () => {
  beforeEach(() => {
    __resetSessionForTests();
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Arun Owner" }, gym });
    profile = PROFILE;
    mockApi();
  });
  afterEach(() => jest.restoreAllMocks());

  it("shows the days left on an active plan", async () => {
    await show();
    expect(await screen.findByText("visits, 30 days")).toBeTruthy();
    expect(screen.getByText("plan left")).toBeTruthy();
    expect(screen.queryByText("no active plan")).toBeNull();
  });

  it("the member's name is the screen's heading, on the text a screen reader reads", async () => {
    await show();
    const heading = await screen.findByRole("header", { name: "Kavya Raman" });
    let wrappers = 0;
    for (let p = heading.parent as { type: unknown; parent: unknown } | null; p; p = p.parent as { type: unknown; parent: unknown } | null) if (p.type === "Text") wrappers++;
    expect(wrappers).toBe(0);
  });

  it("a frozen plan reads as paused, not as no plan at all", async () => {
    profile = { ...PROFILE, status: "frozen", memberships: [{ ...PROFILE.memberships[0], state: "frozen" }] };
    await show();
    expect(await screen.findByText("visits, 30 days")).toBeTruthy();
    expect(screen.getByText("plan paused")).toBeTruthy();
    expect(screen.queryByText("no active plan")).toBeNull();
  });
});

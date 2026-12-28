import { Text } from "react-native";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react-native";
import { BandHeader, BandText } from "@/components/band-header";
import { SectionHeading, Stat, StatStrip, StatTile } from "@/components/blocks";
import { StatusChip } from "@/components/status-chip";
import { ChipGroup } from "@/components/ui";
import { useStackHeader } from "@/hooks/use-stack-header";
import { avatarColors, AVATAR_COLORS, initials, statusBarStyle, withAlpha } from "@/lib/palette";
import { __resetSessionForTests, __setSessionForTests, session } from "@/lib/session";
import { applyTheme } from "@/lib/theme";
import { TOKENS } from "@/lib/tokens";

const mockReplace = jest.fn();
jest.mock("expo-router", () => ({
  useRouter: () => ({ push: jest.fn(), replace: mockReplace, back: jest.fn(), canGoBack: () => true }),
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("expo-image", () => ({ Image: () => null }));

const access = { writable: true, reason: null, isTrial: false, endsAt: null };
const gymA = { slug: "gym-a", name: "Iron Temple", brandColor: "#4338CA", logoUrl: null, timezone: "Asia/Kolkata", currency: "INR", role: "OWNER" as const, permissions: [], access, shop: false, followUps: true };
const summary = (slug: string, name: string) => ({ slug, name, role: "OWNER", brandColor: null, logoUrl: null, appAccess: { allowed: true } });

describe("palette", () => {
  it("makes initials from a name", () => {
    expect(initials("Arun Kumar")).toBe("AK");
    expect(initials("meena")).toBe("M");
    expect(initials("  Priya  S  R ")).toBe("PR");
    expect(initials("   ")).toBe("?");
  });

  it("gives a name the same avatar colours every time, from the fixed set", () => {
    expect(avatarColors("Arun Kumar")).toEqual(avatarColors("Arun Kumar"));
    expect(AVATAR_COLORS).toContainEqual(avatarColors("Meena R"));
    const names = ["Arun Kumar", "Meena R", "Priya S", "Rakesh", "Divya", "Karthik", "Lakshmi", "Suresh"];
    expect(new Set(names.map((n) => avatarColors(n).bg)).size).toBeGreaterThanOrEqual(3);
  });

  it("adds transparency to a colour, and picks the status bar text for the gym colour", () => {
    expect(withAlpha("#ffffff", 0.16)).toBe("rgba(255,255,255,0.16)");
    expect(withAlpha("#4338CA", 0.5)).toBe("rgba(67,56,202,0.5)");
    expect(statusBarStyle("#ffffff")).toBe("light");
    expect(statusBarStyle("#111111")).toBe("dark");
  });
});

describe("shared pieces", () => {
  beforeEach(() => {
    __resetSessionForTests();
    __setSessionForTests({ phase: "signedIn", gym: gymA, gyms: [] });
    mockReplace.mockClear();
  });

  it("status chips have a violet tone for leads", async () => {
    await render(<StatusChip label="New" tone="violet" />);
    expect(screen.getByText("New")).toBeTruthy();
  });

  it("a stat tile with an action is one button that says its number", async () => {
    const onPress = jest.fn();
    await render(<StatTile icon="people" topic="members" value="128" label="Active members" sub="+6 this month" onPress={onPress} />);
    await fireEvent.press(screen.getByRole("button", { name: "128 Active members, +6 this month" }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("each number in a stat strip reads as one item with its label", async () => {
    await render(
      <StatStrip>
        <Stat value="12" label="visits, 30 days" />
        <Stat value="2" label="active plans" divider />
      </StatStrip>,
    );
    expect(screen.getByLabelText("12 visits, 30 days")).toBeTruthy();
    expect(screen.getByLabelText("2 active plans")).toBeTruthy();
  });

  it("band text can be the screen's heading, on the text a screen reader actually reads", async () => {
    await render(
      <BandText header className="text-2xl font-bold">
        Kavya Raman
      </BandText>,
    );
    const heading = screen.getByRole("header", { name: "Kavya Raman" });
    expect(textAncestors(heading)).toBe(0);
  });

  it("a chip group with no visible label still names its group for screen readers", async () => {
    await render(<ChipGroup a11yLabel="Payment" options={[{ value: "full", label: "Paid in full" }]} value="full" onChange={() => {}} />);
    expect(screen.getByLabelText("Payment").props.accessibilityRole).toBe("radiogroup");
  });

  it("a stat tile without an action is not a button", async () => {
    await render(<StatTile icon="log-in" topic="checkins" value="42" label="Check-ins" />);
    expect(screen.getByText("42")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("a section heading is a header and its link is a button", async () => {
    const onPress = jest.fn();
    await render(<SectionHeading icon="time" topic="expiring" title="Expiring soon" action={{ label: "See all", onPress }} />);
    expect(screen.getByRole("header", { name: "Expiring soon" })).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "See all" }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("the header band shows the title, the gym and role, and its extra slots", async () => {
    await render(<BandHeader title="Dashboard" right={<Text>Add</Text>} hero={<Text>Collected today</Text>} />);
    expect(screen.getByRole("header", { name: "Dashboard" })).toBeTruthy();
    expect(screen.getByText("Iron Temple")).toBeTruthy();
    expect(screen.getByText("Owner")).toBeTruthy();
    expect(screen.getByText("Add")).toBeTruthy();
    expect(screen.getByText("Collected today")).toBeTruthy();
    // One gym: nothing to switch to.
    expect(screen.getByRole("button", { name: "Iron Temple, Owner" })).toBeDisabled();
  });

  it("with two gyms, tapping the gym in the band goes to the gym picker", async () => {
    __setSessionForTests({ gyms: [summary("gym-a", "Iron Temple"), summary("gym-b", "Flex Hub")] as never });
    await render(<BandHeader title="Dashboard" />);
    await fireEvent.press(screen.getByRole("button", { name: "Iron Temple, Owner. Switch gym" }));
    expect(session.getState().gym).toBeNull();
    expect(mockReplace).toHaveBeenCalledWith("/select-gym");
  });

  it("stack headers sit on the page colour with ink text, whatever the gym colour", async () => {
    const { result } = await renderHook(() => useStackHeader());
    expect(result.current.headerStyle).toEqual({ backgroundColor: TOKENS.dark.page });
    expect(result.current.headerTintColor).toBe(TOKENS.dark.ink);
    expect(result.current.headerShadowVisible).toBe(false);
    await act(async () => __setSessionForTests({ gym: { ...gymA, brandColor: "#FDE047" } }));
    const yellow = await renderHook(() => useStackHeader());
    expect(yellow.result.current.headerStyle).toEqual({ backgroundColor: TOKENS.dark.page });
  });

  it("stack headers follow Light too", async () => {
    await act(async () => applyTheme("light"));
    const { result } = await renderHook(() => useStackHeader());
    expect(result.current.headerStyle).toEqual({ backgroundColor: TOKENS.light.page });
    expect(result.current.headerTintColor).toBe(TOKENS.light.ink);
    await act(async () => applyTheme("dark"));
  });
});

/** How many Text elements wrap this one. A role on a nested Text is lost on the phone. */
function textAncestors(el: { type: unknown; parent: unknown }): number {
  let n = 0;
  for (let p = el.parent as { type: unknown; parent: unknown } | null; p; p = p.parent as { type: unknown; parent: unknown } | null) if (p.type === "Text") n++;
  return n;
}

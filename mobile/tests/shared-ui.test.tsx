import { act, render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { BandHeader } from "@/components/band-header";
import { StatGrid } from "@/components/blocks";
import { StatusChip } from "@/components/status-chip";
import { Button, Card, EmptyState } from "@/components/ui";
import { Text } from "@/components/text";
import { deriveBrand } from "@/lib/colors";
import { __resetSessionForTests, __setSessionForTests } from "@/lib/session";
import { applyTheme } from "@/lib/theme";
import { TOKENS } from "@/lib/tokens";
import { toneColours } from "@/lib/tones";

jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }) }));
jest.mock("expo-image", () => ({ Image: () => null }));

const GREEN = "#0A3D12";
const gym = (brandColor: string) => ({ shop: false, slug: "run-fit", name: "Run & Fit", brandColor, logoUrl: null, timezone: "Asia/Kolkata", currency: "INR", role: "OWNER" as const, permissions: [], access: { writable: true, reason: null, isTrial: false, endsAt: null } });

type Node = { props?: { style?: unknown; color?: string }; children?: (Node | string)[] | null };
/** Every colour drawn in the rendered tree (text, backgrounds, borders, icon colours). */
function coloursIn(node: unknown): string[] {
  if (!node || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap(coloursIn);
  const n = node as Node;
  const style = (StyleSheet.flatten(n.props?.style as never) ?? {}) as Record<string, unknown>;
  const own = [style.color, style.backgroundColor, style.borderColor, n.props?.color].filter((c): c is string => typeof c === "string").map((c) => c.toLowerCase());
  return [...own, ...(n.children ?? []).flatMap(coloursIn)];
}

/** The widths of the elements whose background is the given colour. */
function sizesWith(node: unknown, colour: string): unknown[] {
  if (!node || typeof node !== "object") return [];
  if (Array.isArray(node)) return node.flatMap((n) => sizesWith(n, colour));
  const n = node as Node;
  const style = (StyleSheet.flatten(n.props?.style as never) ?? {}) as Record<string, unknown>;
  const own = typeof style.backgroundColor === "string" && style.backgroundColor.toLowerCase() === colour ? [style.width] : [];
  return [...own, ...(n.children ?? []).flatMap((c) => sizesWith(c, colour))];
}

describe("calm shared components", () => {
  beforeEach(() => {
    __resetSessionForTests();
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Kalai" }, gym: gym(GREEN), gyms: [] } as never);
    applyTheme("dark");
  });

  it("primary Button is the derived fill with onFill text", async () => {
    await render(<Button label="Save" onPress={() => {}} />);
    const d = deriveBrand(GREEN, "dark");
    expect(StyleSheet.flatten(screen.getByRole("button", { name: "Save" }).props.style).backgroundColor).toBe(d.fill);
    expect(StyleSheet.flatten(screen.getByText("Save").props.style).color).toBe(d.onFill);
  });

  it("StatusChip uses status tokens", async () => {
    // On the charcoal surface the red is lifted just enough to stay readable on its soft chip.
    const view = await render(<StatusChip label="Expired" tone="red" />);
    expect(StyleSheet.flatten(screen.getByText("Expired").props.style).color).toBe(toneColours("red", TOKENS.dark).fg);
    await act(async () => applyTheme("light"));
    await view.rerender(<StatusChip label="Expired" tone="red" />);
    expect(StyleSheet.flatten(screen.getByText("Expired").props.style).color).toBe(TOKENS.light.bad);
  });

  it("EmptyState icon is not the gym colour", async () => {
    await render(<EmptyState icon="people-outline" title="No members yet" />);
    const d = deriveBrand(GREEN, "dark");
    const colours = coloursIn(screen.toJSON());
    expect(colours).not.toContain(d.fill.toLowerCase());
    expect(colours).not.toContain(GREEN.toLowerCase());
    expect(colours).toContain(TOKENS.dark.muted.toLowerCase());
  });

  it("StatGrid labels each cell for screen readers", async () => {
    await render(
      <StatGrid
        cells={[
          { icon: "enter-outline", value: "24", label: "Check-ins today" },
          { icon: "people-outline", value: "312", label: "Active members", sub: "+5 this month", subTone: "good" },
        ]}
      />
    );
    expect(screen.getByLabelText("24 Check-ins today")).toBeTruthy();
    expect(screen.getByLabelText("312 Active members, +5 this month")).toBeTruthy();
    expect(StyleSheet.flatten(screen.getByText("+5 this month").props.style).color).toBe(TOKENS.dark.good);
  });

  it("Card has a hairline border on Dark and no border on Light", async () => {
    const view = await render(
      <Card testID="card">
        <Text>Inside</Text>
      </Card>
    );
    expect(StyleSheet.flatten(screen.getByTestId("card").props.style)).toEqual(expect.objectContaining({ borderWidth: 1, borderColor: TOKENS.dark.line }));
    await act(async () => applyTheme("light"));
    await view.rerender(
      <Card testID="card">
        <Text>Inside</Text>
      </Card>
    );
    expect(StyleSheet.flatten(screen.getByTestId("card").props.style).borderWidth ?? 0).toBe(0);
  });

  it("BandHeader shows the gym, the role and the title, and no coloured band", async () => {
    __setSessionForTests({ phase: "signedIn", user: { id: "u", name: "Kalai" }, gym: gym("#E0CE3A"), gyms: [] } as never);
    await render(<BandHeader title="Members" kicker="28 December" />);
    expect(screen.getByText("Members")).toBeTruthy();
    expect(screen.getByText("28 December")).toBeTruthy();
    expect(screen.getByText(/Run & Fit/)).toBeTruthy();
    expect(screen.getByText(/Owner/)).toBeTruthy();
    const root = screen.toJSON() as Node;
    expect(((StyleSheet.flatten(root.props?.style as never) ?? {}) as { backgroundColor?: string }).backgroundColor).toBeUndefined();
    // The gym colour appears only as the 44pt monogram, never as a band behind the header.
    const fill = deriveBrand("#E0CE3A", "dark").fill.toLowerCase();
    expect(sizesWith(root, fill)).toEqual([44]);
  });
});

import fs from "fs";
import path from "path";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { colorScheme } from "nativewind";
import { renderHook } from "@testing-library/react-native";
import { useBrand } from "@/hooks/use-brand";
import { contrastRatio, deriveBrand } from "@/lib/colors";
import * as palette from "@/lib/palette";
import { withAlpha } from "@/lib/palette";
import { CSS_VARS, TOKENS, type ThemeName, type Tokens } from "@/lib/tokens";
import { loadTheme, navigationThemeFor, setTheme, THEME_KEY } from "@/lib/theme";

jest.mock("expo-router", () => ({ DefaultTheme: { dark: false, colors: {} }, DarkTheme: { dark: true, colors: {} } }));

const THEMES: ThemeName[] = ["dark", "light"];
const SOLID = ["page", "card", "subtle", "ink", "muted", "tabbar", "good", "warn", "bad", "badge"] as const;

/** The variables declared in one `:root { … }` block of global.css. */
function cssBlock(css: string, dark: boolean): Record<string, string> {
  const media = css.indexOf("@media (prefers-color-scheme: dark)");
  const source = dark ? css.slice(media) : css.slice(0, media === -1 ? undefined : media);
  const body = /:root\s*\{([^}]*)\}/.exec(source)?.[1] ?? "";
  const vars: Record<string, string> = {};
  for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) vars[m[1]] = m[2].trim();
  return vars;
}

describe("colour tokens", () => {
  it("tokens: ink and muted read on page, card and subtle", () => {
    for (const name of THEMES) {
      const t = TOKENS[name];
      for (const fg of [t.ink, t.muted]) for (const bg of [t.page, t.card, t.subtle]) expect([name, fg, bg, contrastRatio(fg, bg) >= 4.5]).toEqual([name, fg, bg, true]);
    }
  });

  it("tokens: soft status colours are the status colour at 16% dark / 12% light", () => {
    expect(TOKENS.dark.goodSoft).toBe(withAlpha("#4ADE80", 0.16));
    expect(TOKENS.dark.warnSoft).toBe(withAlpha("#FBBF24", 0.16));
    expect(TOKENS.light.badSoft).toBe(withAlpha("#B91C1C", 0.12));
    expect(TOKENS.light.goodSoft).toBe(withAlpha("#15803D", 0.12));
  });

  it("tokens: the exact values from the design", () => {
    expect(SOLID.map((k) => TOKENS.dark[k])).toEqual(["#0B0B0C", "#161618", "#222225", "#F4F4F5", "#A1A1AA", "#111113", "#4ADE80", "#FBBF24", "#F87171", "#E11D48"]);
    expect(SOLID.map((k) => TOKENS.light[k])).toEqual(["#F5F5F2", "#FFFFFF", "#F0F0EC", "#17171A", "#6B6B70", "#FFFFFF", "#15803D", "#B45309", "#B91C1C", "#E11D48"]);
    expect([TOKENS.dark.line, TOKENS.light.line]).toEqual(["rgba(255,255,255,0.08)", "#E8E8E3"]);
  });

  it("global.css matches TOKENS", () => {
    const css = fs.readFileSync(path.join(__dirname, "../src/global.css"), "utf8");
    for (const name of THEMES) {
      const vars = cssBlock(css, name === "dark");
      for (const key of Object.keys(CSS_VARS) as (keyof Tokens)[]) {
        expect([name, key, (vars[CSS_VARS[key]] ?? "").replace(/\s/g, "").toLowerCase()]).toEqual([name, key, TOKENS[name][key].replace(/\s/g, "").toLowerCase()]);
      }
    }
  });

  it("tailwind colours point at the variables", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- the Tailwind config is CommonJS
    const colors = require("../tailwind.config.js").theme.extend.colors as Record<string, string>;
    for (const key of Object.keys(CSS_VARS) as (keyof Tokens)[]) {
      const cls = CSS_VARS[key].slice(2);
      expect([cls, colors[cls]]).toEqual([cls, `var(${CSS_VARS[key]})`]);
    }
  });
});

describe("the gym colour", () => {
  const BRANDS = ["#E0CE3A", "#0A3D12", "#EA580C", "#4338CA", "#ea580c", "#000000", "#FFFFFF", "#FFF4ED", "#808080", "#111111"];

  it("deriveBrand meets its targets", () => {
    for (const theme of THEMES) {
      const card = TOKENS[theme].card;
      for (const brand of BRANDS) {
        const d = deriveBrand(brand, theme);
        const got = {
          accent: contrastRatio(d.accent, card) >= 4.5,
          // Links also sit straight on the page (a section's "See all").
          accentOnPage: contrastRatio(d.accent, TOKENS[theme].page) >= 4.5,
          mark: contrastRatio(d.mark, card) >= 3,
          onFill: contrastRatio(d.onFill, d.fill) >= 4.3,
          fill: theme === "dark" || contrastRatio(brand, card) < 1.5 ? contrastRatio(d.fill, card) >= 3 : d.fill === brand,
        };
        expect([theme, brand, got]).toEqual([theme, brand, { accent: true, accentOnPage: true, mark: true, onFill: true, fill: true }]);
      }
    }
  });

  it("deriveBrand keeps a grey grey", () => {
    const hex = deriveBrand("#808080", "light").accent;
    const n = parseInt(hex.slice(1), 16);
    const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThanOrEqual(8);
  });

  it("deriveBrand matches the approved boards", () => {
    const green = deriveBrand("#0A3D12", "dark");
    expect([green.accent.toLowerCase(), green.fill.toLowerCase()]).toEqual(["#19992d", "#157f25"]);
    expect(deriveBrand("#4338CA", "dark").fill.toLowerCase()).toBe("#5a50d0");
    // One step darker than the plan's #cd4d0b: Light links are measured against the page (darker than cards).
    expect(deriveBrand("#EA580C", "light").accent.toLowerCase()).toBe("#be480a");
  });
});

describe("theme choice", () => {
  beforeEach(async () => {
    jest.restoreAllMocks();
    await AsyncStorage.clear();
  });

  it("theme: Dark with nothing saved", async () => {
    colorScheme.set("light");
    expect(await loadTheme()).toBe("dark");
    expect(colorScheme.get()).toBe("dark");
  });

  it("theme: a saved Light comes back", async () => {
    await setTheme("light");
    expect(await AsyncStorage.getItem(THEME_KEY)).toBe("light");
    colorScheme.set("dark");
    expect(await loadTheme()).toBe("light");
    expect(colorScheme.get()).toBe("light");
  });

  it("theme: junk or a storage error means Dark", async () => {
    await AsyncStorage.setItem(THEME_KEY, "blue");
    expect(await loadTheme()).toBe("dark");
    jest.spyOn(AsyncStorage, "getItem").mockRejectedValueOnce(new Error("disk"));
    expect(await loadTheme()).toBe("dark");
  });

  it("navigationThemeFor uses the tokens", () => {
    const dark = navigationThemeFor("dark");
    expect([dark.dark, dark.colors.background, dark.colors.card, dark.colors.text]).toEqual([true, TOKENS.dark.page, TOKENS.dark.card, TOKENS.dark.ink]);
    expect(navigationThemeFor("light").colors.background).toBe(TOKENS.light.page);
  });
});

describe("the old colour system", () => {
  it("the old colour system is gone", async () => {
    for (const name of ["TOPICS", "TONES", "AVATAR_COLORS", "avatarColors", "statusBarStyle", "PAGE_BG"]) expect([name, name in palette]).toEqual([name, false]);
    const { result } = await renderHook(() => useBrand());
    expect(Object.keys(result.current).sort()).toEqual(["accent", "base", "fill", "mark", "onFill"]);
  });
});

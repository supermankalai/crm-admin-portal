import { withAlpha } from "./palette";

/**
 * The app's colours, Dark (the default) and Light. Screens use them as classes (`bg-page`,
 * `text-ink`, `border-line`…), which read the CSS variables in global.css; code that needs a raw
 * colour (icons, navigation, charts, inline styles) reads the same values through useTheme().
 * tests/calm-theme.test.tsx keeps global.css and this file in step.
 */
export type ThemeName = "dark" | "light";

export type Tokens = {
  /** Screen background behind cards. */
  page: string;
  /** Cards, sheets, list groups. */
  card: string;
  /** Icon squares, inputs, segmented tracks, placeholders. */
  subtle: string;
  /** Hairlines, card borders, dividers. */
  line: string;
  /** Main text, numbers, primary icons. */
  ink: string;
  /** Secondary text, unselected icons and tab labels. */
  muted: string;
  tabbar: string;
  good: string;
  warn: string;
  bad: string;
  /** Unread counts (white text). */
  badge: string;
  /** Dims the screen behind a sheet. */
  scrim: string;
  /** Status colours at low opacity, behind status words. */
  goodSoft: string;
  warnSoft: string;
  badSoft: string;
};

function withSoft(base: Omit<Tokens, "goodSoft" | "warnSoft" | "badSoft">, alpha: number): Tokens {
  return { ...base, goodSoft: withAlpha(base.good, alpha), warnSoft: withAlpha(base.warn, alpha), badSoft: withAlpha(base.bad, alpha) };
}

export const TOKENS: Record<ThemeName, Tokens> = {
  dark: withSoft(
    {
      page: "#0B0B0C",
      card: "#161618",
      subtle: "#222225",
      line: "rgba(255,255,255,0.08)",
      ink: "#F4F4F5",
      muted: "#A1A1AA",
      tabbar: "#111113",
      good: "#4ADE80",
      warn: "#FBBF24",
      bad: "#F87171",
      badge: "#E11D48",
      scrim: "rgba(0,0,0,0.6)",
    },
    0.16
  ),
  light: withSoft(
    {
      page: "#F5F5F2",
      card: "#FFFFFF",
      subtle: "#F0F0EC",
      line: "#E8E8E3",
      ink: "#17171A",
      muted: "#6B6B70",
      tabbar: "#FFFFFF",
      good: "#15803D",
      warn: "#B45309",
      bad: "#B91C1C",
      badge: "#E11D48",
      scrim: "rgba(23,23,26,0.45)",
    },
    0.12
  ),
};

/** The CSS variable behind each token; the class name is the variable without its dashes. */
export const CSS_VARS: Record<keyof Tokens, string> = {
  page: "--page",
  card: "--card",
  subtle: "--subtle",
  line: "--line",
  ink: "--ink",
  muted: "--muted",
  tabbar: "--tabbar",
  good: "--good",
  warn: "--warn",
  bad: "--bad",
  badge: "--badge",
  scrim: "--scrim",
  goodSoft: "--good-soft",
  warnSoft: "--warn-soft",
  badSoft: "--bad-soft",
};

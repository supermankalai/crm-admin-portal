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
      page: "#1C1F26",
      card: "#23262E",
      subtle: "#16181D",
      line: "rgba(255,255,255,0.06)",
      ink: "#ECEEF2",
      muted: "#A3A9B4",
      tabbar: "#1C1F26",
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

/**
 * The soft surface of the Home screens (Dashboard, the trainer's Schedule, member Home): cards and
 * buttons are the page colour raised with a light top-left edge and a deep bottom-right shadow;
 * wells, bars and the chosen tab are pressed in. `rim` is the faint border on raised parts.
 */
export type Neu = { raised: string; raisedSmall: string; inset: string; rim: string };

export const NEU: Record<ThemeName, Neu> = {
  dark: {
    raised: "-6px -6px 14px rgba(255,255,255,0.035), 8px 8px 20px rgba(0,0,0,0.55)",
    raisedSmall: "-4px -4px 10px rgba(255,255,255,0.035), 5px 5px 12px rgba(0,0,0,0.5)",
    inset: "inset 3px 3px 7px rgba(0,0,0,0.6), inset -3px -3px 7px rgba(255,255,255,0.03)",
    rim: "rgba(255,255,255,0.04)",
  },
  light: {
    raised: "-6px -6px 14px rgba(255,255,255,0.95), 8px 8px 20px rgba(23,23,26,0.1)",
    raisedSmall: "-4px -4px 10px rgba(255,255,255,0.95), 5px 5px 12px rgba(23,23,26,0.1)",
    inset: "inset 3px 3px 7px rgba(23,23,26,0.1), inset -3px -3px 7px rgba(255,255,255,0.9)",
    rim: "rgba(255,255,255,0.6)",
  },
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

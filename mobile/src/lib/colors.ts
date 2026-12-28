/** Brand colour helpers: pick readable text on a gym's brand colour (WCAG contrast). */
import { TOKENS, type ThemeName } from "./tokens";

export const FALLBACK_BRAND = "#ea580c";

function channel(c: number) {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return 0;
  const n = parseInt(m[1], 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

export function contrastRatio(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

/** White or near-black, whichever reads better on the given background. */
export function onColor(background: string): "#ffffff" | "#111111" {
  return contrastRatio(background, "#ffffff") >= contrastRatio(background, "#111111") ? "#ffffff" : "#111111";
}

export function safeBrand(hex: string | null | undefined): string {
  return hex && /^#[0-9a-f]{6}$/i.test(hex) ? hex : FALLBACK_BRAND;
}

/** "#RRGGBB" → hue, saturation and lightness, each 0–1. */
export function hexToHsl(hex: string): [number, number, number] {
  const n = parseInt(hex.replace("#", ""), 16);
  const [r, g, b] = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

/** Hue, saturation and lightness (0–1) → "#rrggbb". */
export function hslToHex(h: number, s: number, l: number): string {
  const part = (n: number) => {
    const k = (n + h * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    const v = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(v * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${part(0)}${part(8)}${part(4)}`;
}

/**
 * The gym colour, made visible on the theme's cards:
 * - `fill` for buttons, the tab pill, selected chips and switches (Dark: at least 3:1 on a card;
 *   Light: the gym colour itself, unless it is nearly white);
 * - `mark` for progress bars and charts (at least 3:1);
 * - `accent` for coloured words and links (at least 4.5:1 on cards and on the page);
 * - `onFill`, white or near-black, for text on `fill`.
 * The lightness steps by 0.03 (up on Dark, down on Light) within 0.04–0.96. Greys keep their
 * own saturation so they don't turn red.
 */
export function deriveBrand(brand: string, theme: ThemeName): { fill: string; mark: string; accent: string; onFill: string } {
  const dark = theme === "dark";
  const card = TOKENS[theme].card;
  const toward = (min: number) => stepToward(brand, card, min, dark);
  const fill = dark || contrastRatio(brand, card) < 1.5 ? toward(3) : brand;
  // Links sit on cards and straight on the page: measure against the one they read worse on
  // (Dark: the lighter card; Light: the darker page).
  const accent = stepToward(brand, dark ? card : TOKENS.light.page, 4.5, dark);
  return { fill, mark: toward(3), accent, onFill: onColor(fill) };
}

/**
 * Steps a colour's lightness by 0.03 (lighter or darker), within 0.04–0.96, until it reaches
 * `min`:1 against `bg`. Coloured hues get at least 50% saturation; greys stay grey.
 */
export function stepToward(color: string, bg: string, min: number, lighter: boolean): string {
  const [h, s, l] = hexToHsl(color);
  const sat = s < 0.1 ? s : Math.max(s, 0.5);
  let c = color;
  let L = l;
  while (contrastRatio(c, bg) < min) {
    const next = Math.min(0.96, Math.max(0.04, L + (lighter ? 0.03 : -0.03)));
    if (next === L) break;
    L = next;
    c = hslToHex(h, sat, L);
  }
  return c;
}

/** The colour readable (4.5:1) on a solid background: darker on light ones, lighter on dark ones. */
export function readableOn(color: string, bg: string, min = 4.5): string {
  return stepToward(color, bg, min, luminance(bg) < 0.18);
}

/** "rgba(r,g,b,a)" laid over a solid "#rrggbb", as a solid "#rrggbb". */
export function overColour(rgba: string, base: string): string {
  const [r, g, b, a] = (/rgba\(([^)]+)\)/.exec(rgba)?.[1] ?? "0,0,0,0").split(",").map(Number);
  const n = parseInt(base.replace("#", ""), 16);
  const mix = (c: number, shift: number) => Math.round(c * a + ((n >> shift) & 255) * (1 - a));
  return `#${[mix(r, 16), mix(g, 8), mix(b, 0)].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

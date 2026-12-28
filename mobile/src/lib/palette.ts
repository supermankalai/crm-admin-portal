/**
 * The app's colour set. The gym colour (useBrand) is for the header band, main buttons, selected
 * chips, switches and the active tab. Topic colours mark what a number or section is about. Status
 * tones say how something stands, and always come with words.
 */

/** Solid colour (icon squares, bars) and its tint (tile and card backgrounds). */
export const TOPICS = {
  money: { solid: "#059669", tint: "#D1FAE5" },
  members: { solid: "#4F46E5", tint: "#E0E7FF" },
  checkins: { solid: "#0284C7", tint: "#E0F2FE" },
  followUps: { solid: "#7C3AED", tint: "#EDE9FE" },
  expiring: { solid: "#D97706", tint: "#FEF3C7" },
  dues: { solid: "#E11D48", tint: "#FFE4E6" },
  shop: { solid: "#DB2777", tint: "#FCE7F3" },
  visits: { solid: "#0D9488", tint: "#CCFBF1" },
  neutral: { solid: "#52525B", tint: "#F4F4F5" },
} as const;
export type Topic = keyof typeof TOPICS;

/** Status chips and coloured states: background and text. */
export const TONES = {
  green: { bg: "#DCFCE7", fg: "#166534", solid: "#15803D" },
  sky: { bg: "#E0F2FE", fg: "#075985", solid: "#0369A1" },
  amber: { bg: "#FEF3C7", fg: "#92400E", solid: "#B45309" },
  red: { bg: "#FEE2E2", fg: "#991B1B", solid: "#B91C1C" },
  zinc: { bg: "#F4F4F5", fg: "#3F3F46", solid: "#3F3F46" },
  violet: { bg: "#EDE9FE", fg: "#5B21B6", solid: "#6D28D9" },
} as const;
export type Tone = keyof typeof TONES;

/** Pastel pairs for people without a photo. */
export const AVATAR_COLORS = [
  { bg: "#FCE7F3", fg: "#9D174D" },
  { bg: "#E0F2FE", fg: "#075985" },
  { bg: "#DCFCE7", fg: "#166534" },
  { bg: "#FEF3C7", fg: "#92400E" },
  { bg: "#EDE9FE", fg: "#5B21B6" },
  { bg: "#E0E7FF", fg: "#3730A3" },
] as const;

/** The same person always gets the same pair. */
export function avatarColors(name: string): (typeof AVATAR_COLORS)[number] {
  let h = 0;
  for (const ch of name.trim().toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

/** First letters of the first and last words: "Arun Kumar" → "AK", "Meena" → "M". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  const first = words[0][0];
  const last = words.length > 1 ? words[words.length - 1][0] : "";
  return (first + last).toUpperCase();
}

/** "#RRGGBB" → "rgba(r,g,b,a)". */
export function withAlpha(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1], 16) : 0;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

/** Status bar icons that read on the gym colour. */
export function statusBarStyle(onBrand: string): "light" | "dark" {
  return onBrand.toLowerCase() === "#ffffff" ? "light" : "dark";
}

/** Page background behind cards. */
export const PAGE_BG = "#F4F4F5";

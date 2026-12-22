/** Home screen promo banners: owners and managers put them up, every member of the gym sees them. */

export const BANNER_KINDS = ["DESIGNED", "IMAGE"] as const;
export type BannerKind = (typeof BANNER_KINDS)[number];

/** Fixed colour schemes, chosen so the text always has enough contrast. */
export const BANNER_THEMES = ["BRAND", "DARK", "SUNNY"] as const;
export type BannerTheme = (typeof BANNER_THEMES)[number];
export const BANNER_THEME_LABELS: Record<BannerTheme, string> = { BRAND: "Gym colour", DARK: "Dark", SUNNY: "Sunny yellow" };

export const BANNER_ACTIONS = ["NONE", "PRODUCT", "SHOP", "CLASSES", "ANNOUNCEMENT"] as const;
export type BannerAction = (typeof BANNER_ACTIONS)[number];
export const BANNER_ACTION_LABELS: Record<BannerAction, string> = {
  NONE: "Nothing",
  PRODUCT: "A shop product",
  SHOP: "The gym shop",
  CLASSES: "Classes",
  ANNOUNCEMENT: "An announcement",
};

export const BANNER_LIMITS = { maxActive: 5, label: 24, title: 60, subtitle: 90, button: 20, alt: 120 } as const;

export function defaultButtonText(action: BannerAction): string | null {
  switch (action) {
    case "PRODUCT":
      return "Add to cart";
    case "SHOP":
      return "Shop now";
    case "CLASSES":
      return "See classes";
    case "ANNOUNCEMENT":
      return "Read more";
    default:
      return null;
  }
}

export type BannerStatus = "live" | "scheduled" | "ended" | "off" | "target_missing";

export const BANNER_STATUS_LABELS: Record<BannerStatus, string> = {
  live: "Live",
  scheduled: "Scheduled",
  ended: "Ended",
  off: "Off",
  target_missing: "Hidden",
};

type Dated = { isActive: boolean; startsOn: string | null; endsOn: string | null };

/**
 * Where a banner stands today. Dates are gym-local YYYY-MM-DD strings, both ends inclusive.
 * `targetOk` says its product or announcement can still be shown to members.
 */
export function bannerStatus(b: Dated, todayLocal: string, targetOk: boolean): BannerStatus {
  if (!b.isActive) return "off";
  if (b.endsOn && b.endsOn < todayLocal) return "ended";
  if (b.startsOn && b.startsOn > todayLocal) return "scheduled";
  if (!targetOk) return "target_missing";
  return "live";
}

/** Counts toward the "5 on at once" limit: switched on, not deleted, not ended (scheduled counts). */
export function countsTowardCap(b: Dated & { deletedAt: Date | null }, todayLocal: string): boolean {
  return b.isActive && !b.deletedAt && !(b.endsOn && b.endsOn < todayLocal);
}

export type BannerColors = { background: string; text: string; mutedText: string; buttonBackground: string; buttonText: string };

const DARK_TEXT = "#111827";
const LIGHT_TEXT = "#ffffff";
const DEFAULT_BRAND = "#ea580c";

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** White or near-black, whichever reads better on `background`. */
function readableOn(background: string): string {
  const l = luminance(background);
  const onWhite = 1.05 / (l + 0.05);
  const onDark = (l + 0.05) / (luminance(DARK_TEXT) + 0.05);
  return onWhite >= onDark ? LIGHT_TEXT : DARK_TEXT;
}

/** The colours of a designed banner. Shared by the web preview and the member app so they match. */
export function bannerColors(theme: BannerTheme, brandColor: string): BannerColors {
  const brand = /^#[0-9a-fA-F]{6}$/.test(brandColor) ? brandColor.toLowerCase() : DEFAULT_BRAND;
  switch (theme) {
    case "DARK":
      return { background: DARK_TEXT, text: LIGHT_TEXT, mutedText: "#d1d5db", buttonBackground: brand, buttonText: readableOn(brand) };
    case "SUNNY":
      return { background: "#facc15", text: DARK_TEXT, mutedText: "#374151", buttonBackground: DARK_TEXT, buttonText: LIGHT_TEXT };
    default: {
      const text = readableOn(brand);
      return { background: brand, text, mutedText: text, buttonBackground: text, buttonText: brand };
    }
  }
}

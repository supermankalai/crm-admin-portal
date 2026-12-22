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

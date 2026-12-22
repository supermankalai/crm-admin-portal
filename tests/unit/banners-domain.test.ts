import { describe, expect, it } from "vitest";
import { BANNER_LIMITS, bannerColors, bannerStatus, countsTowardCap, defaultButtonText } from "@/domain/banners";
import { homeBannerSchema } from "@/lib/validation/banners";

const on = { isActive: true, startsOn: null, endsOn: null };

describe("banner status", () => {
  it("bannerStatus uses gym-local dates", () => {
    expect(bannerStatus({ isActive: true, startsOn: "2026-12-23", endsOn: null }, "2026-12-23", true)).toBe("live");
    expect(bannerStatus({ isActive: true, startsOn: null, endsOn: "2026-12-23" }, "2026-12-23", true)).toBe("live");
    expect(bannerStatus({ isActive: true, startsOn: null, endsOn: "2026-12-22" }, "2026-12-23", true)).toBe("ended");
    expect(bannerStatus({ isActive: true, startsOn: "2026-12-24", endsOn: null }, "2026-12-23", true)).toBe("scheduled");
    expect(bannerStatus({ ...on, isActive: false }, "2026-12-23", true)).toBe("off");
    expect(bannerStatus(on, "2026-12-23", false)).toBe("target_missing");
    // Off wins over everything; ended wins over a missing target.
    expect(bannerStatus({ isActive: false, startsOn: null, endsOn: "2026-12-01" }, "2026-12-23", false)).toBe("off");
    expect(bannerStatus({ isActive: true, startsOn: null, endsOn: "2026-12-01" }, "2026-12-23", false)).toBe("ended");
  });

  it("countsTowardCap counts scheduled, not ended", () => {
    expect(countsTowardCap({ isActive: true, startsOn: "2027-01-05", endsOn: null, deletedAt: null }, "2026-12-23")).toBe(true);
    expect(countsTowardCap({ isActive: true, startsOn: null, endsOn: "2026-12-22", deletedAt: null }, "2026-12-23")).toBe(false);
    expect(countsTowardCap({ isActive: false, startsOn: null, endsOn: null, deletedAt: null }, "2026-12-23")).toBe(false);
    expect(countsTowardCap({ isActive: true, startsOn: null, endsOn: null, deletedAt: new Date() }, "2026-12-23")).toBe(false);
    expect(BANNER_LIMITS.maxActive).toBe(5);
  });

  it("defaultButtonText per action", () => {
    expect(defaultButtonText("PRODUCT")).toBe("Add to cart");
    expect(defaultButtonText("SHOP")).toBe("Shop now");
    expect(defaultButtonText("CLASSES")).toBe("See classes");
    expect(defaultButtonText("ANNOUNCEMENT")).toBe("Read more");
    expect(defaultButtonText("NONE")).toBeNull();
  });
});

describe("banner form", () => {
  const designed = { kind: "DESIGNED", title: "New year offer", theme: "DARK", action: "NONE" };
  it("accepts a designed banner and blanks empty optional text", () => {
    const r = homeBannerSchema.parse({ ...designed, label: "", subtitle: "  " });
    expect(r).toMatchObject({ kind: "DESIGNED", label: null, subtitle: null, isActive: true });
  });
  it("rejects a designed banner without a title, or a 61-character title", () => {
    expect(homeBannerSchema.safeParse({ ...designed, title: "" }).success).toBe(false);
    expect(homeBannerSchema.safeParse({ ...designed, title: "x".repeat(61) }).success).toBe(false);
  });
  it("rejects an image banner without a description", () => {
    expect(homeBannerSchema.safeParse({ kind: "IMAGE", action: "SHOP" }).success).toBe(false);
    expect(homeBannerSchema.safeParse({ kind: "IMAGE", action: "SHOP", altText: "Whey offer" }).success).toBe(true);
  });
  it("needs the target for product and announcement banners", () => {
    expect(homeBannerSchema.safeParse({ ...designed, action: "PRODUCT" }).success).toBe(false);
    expect(homeBannerSchema.safeParse({ ...designed, action: "PRODUCT", productId: "p1" }).success).toBe(true);
    expect(homeBannerSchema.safeParse({ ...designed, action: "ANNOUNCEMENT" }).success).toBe(false);
  });
  it("rejects an end date before the start date", () => {
    expect(homeBannerSchema.safeParse({ ...designed, startsOn: "2026-12-24", endsOn: "2026-12-23" }).success).toBe(false);
    expect(homeBannerSchema.safeParse({ ...designed, startsOn: "2026-12-24", endsOn: "2026-12-24" }).success).toBe(true);
  });
});

describe("banner colours", () => {
  it("uses the gym colour with readable text", () => {
    expect(bannerColors("BRAND", "#1d4ed8")).toMatchObject({ background: "#1d4ed8", text: "#ffffff" });
    // White on the default orange is under 4.5:1, so it gets dark text.
    expect(bannerColors("BRAND", "#ea580c").text).toBe("#16130f");
    // A pale brand colour gets dark text, not white.
    expect(bannerColors("BRAND", "#fde68a").text).toBe("#16130f");
  });
  it("has fixed dark and sunny schemes", () => {
    expect(bannerColors("DARK", "#ea580c")).toMatchObject({ background: "#16130f", text: "#ffffff", buttonBackground: "#ea580c" });
    expect(bannerColors("SUNNY", "#ea580c")).toMatchObject({ background: "#fde68a", text: "#16130f" });
  });
  it("falls back to the default colour when the brand colour isn't a hex colour", () => {
    expect(bannerColors("BRAND", "orange").background).toBe("#ea580c");
  });
});

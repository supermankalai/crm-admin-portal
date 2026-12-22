import "server-only";
import { bannerStatus, type BannerAction, type BannerKind, type BannerStatus, type BannerTheme } from "@/domain/banners";
import { toDateString } from "@/domain/dates";
import type { Tx } from "@/server/db/context";
import { todayFor } from "@/server/services/members/shared";
import { shopAvailable } from "@/server/services/shop/shared";
import { assertCan, inTenant } from "@/server/tenant/guards";
import type { TenantContext } from "@/server/tenant/types";

export type BannerView = {
  id: string;
  kind: BannerKind;
  theme: BannerTheme | null;
  label: string | null;
  title: string | null;
  subtitle: string | null;
  altText: string | null;
  imageFileId: string | null;
  imageUrl: string | null;
  action: BannerAction;
  productId: string | null;
  productName: string | null;
  announcementId: string | null;
  announcementTitle: string | null;
  buttonText: string | null;
  startsOn: string | null;
  endsOn: string | null;
  sortOrder: number;
  isActive: boolean;
  status: BannerStatus;
};

export const BANNER_SELECT = {
  id: true, kind: true, theme: true, label: true, title: true, subtitle: true, altText: true, imageFileId: true,
  action: true, productId: true, announcementId: true, buttonText: true, startsOn: true, endsOn: true, sortOrder: true, isActive: true,
} as const;

type BannerRow = {
  id: string; kind: BannerKind; theme: BannerTheme | null; label: string | null; title: string | null; subtitle: string | null;
  altText: string | null; imageFileId: string | null; action: BannerAction; productId: string | null; announcementId: string | null;
  buttonText: string | null; startsOn: Date | null; endsOn: Date | null; sortOrder: number; isActive: boolean;
};

export type BannerTargets = {
  /** Products members can see right now (shop in plan, visible, not archived), by id. */
  products: Map<string, { name: string; priceMinor: number; currency: string; photoId: string | null; inStock: boolean; options: string[] }>;
  /** Announcements members can see (EVERYONE or MEMBERS), by id. */
  announcements: Map<string, { title: string }>;
};

/** Loads the products and announcements these banners point at, keeping only what members may see. */
export async function loadBannerTargets(tx: Tx, ctx: TenantContext, rows: Pick<BannerRow, "productId" | "announcementId">[]): Promise<BannerTargets> {
  const productIds = [...new Set(rows.map((r) => r.productId).filter((v): v is string => Boolean(v)))];
  const announcementIds = [...new Set(rows.map((r) => r.announcementId).filter((v): v is string => Boolean(v)))];
  const products = productIds.length && shopAvailable(ctx)
    ? await tx.shopProduct.findMany({
        where: { id: { in: productIds }, deletedAt: null, isVisible: true },
        select: { id: true, name: true, priceMinor: true, currency: true, photoId: true, inStock: true, options: true },
      })
    : [];
  const announcements = announcementIds.length
    ? await tx.announcement.findMany({ where: { id: { in: announcementIds }, audience: { in: ["EVERYONE", "MEMBERS"] } }, select: { id: true, title: true } })
    : [];
  return {
    products: new Map(products.map(({ id, ...p }) => [id, { ...p, options: p.options ?? [] }])),
    announcements: new Map(announcements.map(({ id, title }) => [id, { title }])),
  };
}

/** Whether the banner's button still leads somewhere a member can go. */
export function bannerTargetOk(row: Pick<BannerRow, "action" | "productId" | "announcementId">, targets: BannerTargets, shopOn: boolean): boolean {
  switch (row.action) {
    case "PRODUCT":
      return Boolean(row.productId && targets.products.has(row.productId));
    case "SHOP":
      return shopOn;
    case "ANNOUNCEMENT":
      return Boolean(row.announcementId && targets.announcements.has(row.announcementId));
    default:
      return true;
  }
}

/** Staff list of every banner (not deleted), in home screen order. */
export async function listBanners(ctx: TenantContext): Promise<BannerView[]> {
  assertCan(ctx, "banners.manage");
  const today = todayFor(ctx);
  const shopOn = shopAvailable(ctx);
  return inTenant(ctx, async (tx) => {
    const rows: BannerRow[] = await tx.homeBanner.findMany({ where: { deletedAt: null }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: BANNER_SELECT });
    const targets = await loadBannerTargets(tx, ctx, rows);
    return rows.map((r) => {
      const startsOn = r.startsOn ? toDateString(r.startsOn) : null;
      const endsOn = r.endsOn ? toDateString(r.endsOn) : null;
      return {
        ...r,
        startsOn,
        endsOn,
        imageUrl: r.imageFileId ? `/api/g/${ctx.gym.slug}/files/${r.imageFileId}` : null,
        productName: (r.productId && targets.products.get(r.productId)?.name) || null,
        announcementTitle: (r.announcementId && targets.announcements.get(r.announcementId)?.title) || null,
        status: bannerStatus({ isActive: r.isActive, startsOn, endsOn }, today, bannerTargetOk(r, targets, shopOn)),
      };
    });
  });
}

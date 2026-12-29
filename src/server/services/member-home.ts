import "server-only";
import { bannerStatus, defaultButtonText, type BannerAction, type BannerKind, type BannerTheme } from "@/domain/banners";
import { addDays, monthBounds, toDateString } from "@/domain/dates";
import { currentMembership } from "@/domain/membership";
import { signedFilePath } from "@/server/mobile/files";
import { BANNER_SELECT, bannerTargetOk, loadBannerTargets, type BannerRow } from "@/server/services/banners/views";
import { asRecord, loadMemberships, today, view } from "@/server/services/member-app";
import { inMember, type MemberContext } from "@/server/tenant/member";

/** The member app's home screen: promo banners and a short summary of the member's plan and visits. */

export type MemberBannerView = {
  id: string;
  kind: BannerKind;
  theme: BannerTheme | null;
  label: string | null;
  title: string | null;
  subtitle: string | null;
  altText: string | null;
  imageUrl: string | null;
  /** The image's file id: stable across signed links, so the app can cache by it. */
  imageKey: string | null;
  action: BannerAction;
  buttonText: string;
  product: { id: string; name: string; priceMinor: number; currency: string; photoUrl: string | null; options: string[]; inStock: boolean } | null;
  announcementId: string | null;
};

const shopOn = (ctx: MemberContext) => Boolean(ctx.plan?.features.shop);

/** Banners that are live today (gym time) and lead somewhere the member can go, in order. */
export async function memberHomeBanners(ctx: MemberContext): Promise<{ banners: MemberBannerView[] }> {
  const day = today(ctx);
  const shop = shopOn(ctx);
  const { rows, targets } = await inMember(ctx, async (tx) => {
    // Member RLS already limits this to switched-on, not-deleted banners of their gym.
    const rows: BannerRow[] = await tx.homeBanner.findMany({ where: { deletedAt: null, isActive: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: BANNER_SELECT });
    return { rows, targets: await loadBannerTargets(tx, shop, rows) };
  });
  const banners: MemberBannerView[] = [];
  for (const r of rows) {
    const startsOn = r.startsOn ? toDateString(r.startsOn) : null;
    const endsOn = r.endsOn ? toDateString(r.endsOn) : null;
    if (bannerStatus({ isActive: r.isActive, startsOn, endsOn }, day, bannerTargetOk(r, targets, shop)) !== "live") continue;
    if (r.kind === "IMAGE" && !r.imageFileId) continue; // picture not uploaded yet
    const p = r.action === "PRODUCT" && r.productId ? targets.products.get(r.productId) : undefined;
    banners.push({
      id: r.id,
      kind: r.kind,
      theme: r.theme,
      label: r.label,
      title: r.title,
      subtitle: r.subtitle,
      altText: r.altText,
      imageUrl: r.imageFileId ? signedFilePath(r.imageFileId, ctx.user.id, ctx.gym.id) : null,
      imageKey: r.imageFileId,
      action: r.action,
      buttonText: r.action === "NONE" ? "" : (r.buttonText ?? defaultButtonText(r.action) ?? ""),
      product: p && r.productId
        ? { id: r.productId, name: p.name, priceMinor: p.priceMinor, currency: p.currency, photoUrl: p.photoId ? signedFilePath(p.photoId, ctx.user.id, ctx.gym.id) : null, options: p.options, inStock: p.inStock }
        : null,
      announcementId: r.action === "ANNOUNCEMENT" ? r.announcementId : null,
    });
  }
  return { banners };
}

export type MemberHomeSummary = {
  planName: string | null;
  state: "active" | "frozen" | "none";
  daysLeft: number | null;
  visitsThisMonth: number;
  nextClass: { name: string; startsAt: string } | null;
  /** A freeze the member asked for that is waiting for the gym. */
  freezeRequest: { id: string; startDate: string; days: number; newEndDate: string } | null;
};

/** How far ahead the home screen looks for the member's next booked class. */
const NEXT_CLASS_DAYS = 60;

export async function memberHomeSummary(ctx: MemberContext): Promise<MemberHomeSummary> {
  const day = today(ctx);
  const { memberships } = await loadMemberships(ctx);
  const current = currentMembership(memberships.map((m) => ({ ...asRecord(m), row: m })), day);
  const v = current ? view(current.row, day) : null;
  const state = v?.state === "active" ? "active" : v?.state === "frozen" ? "frozen" : "none";

  const month = monthBounds(day, ctx.gym.timezone);
  const now = new Date();
  const { visits, schedule, booked, pending } = await inMember(ctx, async (tx) => {
    const pending = current
      ? await tx.freezeRequest.findFirst({ where: { membershipId: current.row.id, status: "PENDING" }, select: { id: true, startDate: true, days: true } })
      : null;
    const visits = await tx.checkIn.count({ where: { memberId: ctx.memberId, checkedInAt: { gte: month.start, lt: month.end } } });
    const booked = await tx.booking.findMany({ where: { memberId: ctx.memberId, status: "BOOKED" }, select: { sessionId: true } });
    const schedule = booked.length
      ? await tx.$queryRaw<{ id: string; starts_at: Date; status: string; class_name: string }[]>`
          SELECT id, starts_at, status, class_name FROM member_class_schedule(${now}, ${new Date(now.getTime() + NEXT_CLASS_DAYS * 86_400_000)})`
      : [];
    return { visits, schedule, booked, pending };
  });
  const mine = new Set(booked.map((b) => b.sessionId));
  const next = schedule.find((s) => mine.has(s.id) && s.status === "SCHEDULED");

  return {
    planName: v && state !== "none" ? v.planName : null,
    state,
    daysLeft: state === "active" && v ? v.daysRemaining : null,
    visitsThisMonth: visits,
    nextClass: next ? { name: next.class_name, startsAt: next.starts_at.toISOString() } : null,
    freezeRequest: pending && current
      ? { id: pending.id, startDate: toDateString(pending.startDate), days: pending.days, newEndDate: addDays(current.endDate, pending.days) }
      : null,
  };
}


/** The gym's front desk phone and address, shown when a member taps "Renew". */
export async function memberGymContact(ctx: MemberContext): Promise<{ phone: string | null; address: string | null }> {
  const gym = await inMember(ctx, (tx) => tx.gym.findUnique({ where: { id: ctx.gym.id }, select: { phone: true, address: true } }));
  return { phone: gym?.phone ?? null, address: gym?.address ?? null };
}

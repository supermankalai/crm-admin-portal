import type { Metadata } from "next";
import type { CSSProperties } from "react";
import { GalleryHorizontal } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/panel";
import { StatusDot } from "@/components/status-dot";
import { BANNER_LIMITS, BANNER_STATUS_LABELS, type BannerStatus } from "@/domain/banners";
import { formatDate } from "@/domain/dates";
import type { RowTone } from "@/domain/member-list";
import { bannerTargetOptions, listBanners, type BannerView } from "@/server/services/banners/views";
import { shopAvailable } from "@/server/services/shop/shared";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { BannerDialog, type BannerFormValues } from "./banner-dialog";
import { BannerPreview } from "./banner-preview";
import { BannerSwitch, DeleteBannerButton, MoveButtons } from "./banner-row";

export const metadata: Metadata = { title: "Home banners" };

const TONE: Record<BannerStatus, RowTone> = {
  live: "good",
  scheduled: "info",
  ended: "neutral",
  off: "neutral",
  target_missing: "warn",
};

/** Why a banner isn't showing, in words an owner can act on. */
function statusText(b: BannerView): string {
  if (b.status === "target_missing") {
    if (b.action === "PRODUCT") return "Hidden: product not in the shop";
    if (b.action === "ANNOUNCEMENT") return "Hidden: announcement removed";
    return "Hidden: shop not in your plan";
  }
  if (b.status === "live" && b.kind === "IMAGE" && !b.imageFileId) return "Hidden: no image yet";
  return BANNER_STATUS_LABELS[b.status];
}

function statusTone(b: BannerView): RowTone {
  if (b.status === "live" && b.kind === "IMAGE" && !b.imageFileId) return "warn";
  return TONE[b.status];
}

function dates(b: BannerView, tz: string): string | null {
  if (b.startsOn && b.endsOn) return `${formatDate(b.startsOn, tz)} to ${formatDate(b.endsOn, tz)}`;
  if (b.startsOn) return `From ${formatDate(b.startsOn, tz)}`;
  if (b.endsOn) return `Until ${formatDate(b.endsOn, tz)}`;
  return null;
}

function target(b: BannerView): string {
  if (b.action === "PRODUCT") return `Opens ${b.productName ?? "a product that's no longer in the shop"}`;
  if (b.action === "ANNOUNCEMENT") return `Opens "${b.announcementTitle ?? "a removed announcement"}"`;
  if (b.action === "SHOP") return "Opens the gym shop";
  if (b.action === "CLASSES") return "Opens classes";
  return "Doesn't open anything";
}

const formValues = (b: BannerView): BannerFormValues => ({
  kind: b.kind,
  theme: b.theme ?? "BRAND",
  label: b.label ?? "",
  title: b.title ?? "",
  subtitle: b.subtitle ?? "",
  altText: b.altText ?? "",
  action: b.action,
  productId: b.productId ?? "",
  announcementId: b.announcementId ?? "",
  buttonText: b.buttonText ?? "",
  startsOn: b.startsOn ?? "",
  endsOn: b.endsOn ?? "",
  isActive: b.isActive,
});

export default async function HomeBannersPage({ params }: { params: Promise<{ gymSlug: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "banners.manage")) return <AccessDenied what="home banners" />;
  const [banners, options] = await Promise.all([listBanners(ctx), bannerTargetOptions(ctx)]);
  const canManage = ctx.access.writable && !ctx.supportSessionId;
  const slug = ctx.gym.slug;
  const tz = ctx.gym.timezone;
  const shopOn = shopAvailable(ctx);
  const dialogProps = { gymSlug: slug, brandColor: ctx.gym.brandColor, shopOn, products: options.products, announcements: options.announcements };
  const add = canManage && <BannerDialog {...dialogProps} />;
  const onCount = banners.filter((b) => b.isActive).length;

  return (
    <>
      <PageHeader
        title="Home banners"
        description={`Promos on the member app's home screen. Every member sees the same banners, in this order. Up to ${BANNER_LIMITS.maxActive} can be on at once.`}
        actions={banners.length > 0 && add}
      />
      <Panel
        title={banners.length > 0 ? "In the app" : undefined}
        description={banners.length > 0 ? `Members see them top to bottom. ${onCount} of ${BANNER_LIMITS.maxActive} switched on.` : undefined}
        body="flush"
      >
        {banners.length === 0 ? (
          <EmptyState icon={<GalleryHorizontal />} title="No banners yet" description="Put an offer, a new product or a class on the app's home screen." action={add} />
        ) : (
          <ul className="divide-y border-t">
            {banners.map((b, i) => {
              const name = b.title ?? b.altText ?? "Banner";
              const when = dates(b, tz);
              return (
                <li key={b.id} className="flex animate-row-in flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center sm:px-6" style={{ "--i": Math.min(i, 12) } as CSSProperties}>
                  <div className="w-full shrink-0 sm:w-52">
                    <BannerPreview
                      kind={b.kind}
                      theme={b.theme ?? "BRAND"}
                      label={b.label ?? ""}
                      title={b.title ?? ""}
                      subtitle={b.subtitle ?? ""}
                      buttonText={b.buttonText ?? ""}
                      action={b.action}
                      altText={b.altText ?? ""}
                      imageSrc={b.imageUrl}
                      brandColor={ctx.gym.brandColor}
                    />
                  </div>
                  <div className="grid min-w-0 flex-1 gap-1">
                    <span className="truncate text-[15px] font-semibold">{name}</span>
                    <StatusDot tone={statusTone(b)} className="whitespace-normal">
                      {statusText(b)}
                    </StatusDot>
                    <p className="text-sm text-muted-foreground">
                      {target(b)}
                      {when ? `, ${when.charAt(0).toLowerCase()}${when.slice(1)}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <BannerSwitch gymSlug={slug} bannerId={b.id} name={name} checked={b.isActive} disabled={!canManage} />
                    {canManage && (
                      <>
                        <MoveButtons gymSlug={slug} bannerId={b.id} name={name} first={i === 0} last={i === banners.length - 1} />
                        <BannerDialog {...dialogProps} banner={{ ...formValues(b), bannerId: b.id, name, imageUrl: b.imageUrl }} />
                        <DeleteBannerButton gymSlug={slug} bannerId={b.id} name={name} />
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
    </>
  );
}

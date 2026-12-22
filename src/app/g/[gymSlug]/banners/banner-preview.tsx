import { bannerColors, defaultButtonText, type BannerAction, type BannerKind, type BannerTheme } from "@/domain/banners";

export type PreviewProps = {
  kind: BannerKind;
  theme: BannerTheme;
  label: string;
  title: string;
  subtitle: string;
  buttonText: string;
  action: BannerAction;
  altText: string;
  imageSrc: string | null;
  brandColor: string;
};

/** How the banner looks on the member app's home screen (same colours and layout as the app). */
export function BannerPreview(p: PreviewProps) {
  const button = p.action === "NONE" ? "" : p.buttonText.trim() || defaultButtonText(p.action) || "";
  if (p.kind === "IMAGE") {
    return (
      <div data-testid="banner-preview" className="relative aspect-[2.4/1] w-full overflow-hidden rounded-2xl bg-muted">
        {p.imageSrc ? (
          // eslint-disable-next-line @next/next/no-img-element -- a local preview or the gym's file route
          <img src={p.imageSrc} alt={p.altText} className="size-full object-cover" />
        ) : (
          <span className="grid size-full place-items-center text-sm text-muted-foreground">Your image (2.4 : 1, for example 1200 × 500)</span>
        )}
        {button && <span className="absolute bottom-3 left-3 rounded-full bg-white px-3 py-1 text-xs font-semibold text-gray-900 shadow">{button}</span>}
      </div>
    );
  }
  const c = bannerColors(p.theme, p.brandColor);
  return (
    <div data-testid="banner-preview" className="flex aspect-[2.4/1] w-full flex-col justify-center gap-1 overflow-hidden rounded-2xl px-5" style={{ background: c.background, color: c.text }}>
      {p.label.trim() && <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: c.mutedText }}>{p.label}</span>}
      <span className="line-clamp-2 text-lg font-bold leading-tight">{p.title.trim() || "Your title"}</span>
      {p.subtitle.trim() && <span className="line-clamp-1 text-sm" style={{ color: c.mutedText }}>{p.subtitle}</span>}
      {button && (
        <span className="mt-1 self-start rounded-full px-3 py-1 text-xs font-semibold" style={{ background: c.buttonBackground, color: c.buttonText }}>
          {button}
        </span>
      )}
    </div>
  );
}

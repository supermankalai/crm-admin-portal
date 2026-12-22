"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { BANNER_ACTION_LABELS, BANNER_ACTIONS, BANNER_LIMITS, BANNER_THEME_LABELS, BANNER_THEMES, type BannerAction, type BannerKind, type BannerTheme } from "@/domain/banners";
import { saveBannerAction, uploadBannerImageAction } from "./actions";
import { BannerPreview } from "./banner-preview";

export type BannerFormValues = {
  kind: BannerKind;
  theme: BannerTheme;
  label: string;
  title: string;
  subtitle: string;
  altText: string;
  action: BannerAction;
  productId: string;
  announcementId: string;
  buttonText: string;
  startsOn: string;
  endsOn: string;
  isActive: boolean;
};

const NEW: BannerFormValues = { kind: "DESIGNED", theme: "BRAND", label: "", title: "", subtitle: "", altText: "", action: "NONE", productId: "", announcementId: "", buttonText: "", startsOn: "", endsOn: "", isActive: true };

type Option = { id: string; name: string };

/** Add or edit a home banner, with a live preview of how it looks in the app. */
export function BannerDialog({
  gymSlug,
  brandColor,
  shopOn,
  products,
  announcements,
  banner,
}: {
  gymSlug: string;
  brandColor: string;
  shopOn: boolean;
  products: Option[];
  announcements: Option[];
  banner?: BannerFormValues & { bannerId: string; name: string; imageUrl: string | null };
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [v, setV] = useState<BannerFormValues>(banner ?? NEW);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [picked, setPicked] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const id = (f: string) => `${banner?.bannerId ?? "new"}-banner-${f}`;
  const set = <K extends keyof BannerFormValues>(k: K, value: BannerFormValues[K]) => setV((x) => ({ ...x, [k]: value }));
  const err = (f: string) => (errors[f] ? <p className="text-sm text-destructive">{errors[f]}</p> : null);
  const actions = BANNER_ACTIONS.filter((a) => shopOn || (a !== "PRODUCT" && a !== "SHOP") || a === v.action);

  // Free the local preview URL when it changes or the dialog goes away.
  useEffect(() => () => void (picked && URL.revokeObjectURL(picked)), [picked]);

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    setPicked(f ? URL.createObjectURL(f) : null);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const chosen = file.current?.files?.[0];
    if (v.kind === "IMAGE" && !chosen && !banner?.imageUrl) return setErrors({ file: "Choose an image to upload" });
    start(async () => {
      const common = { action: v.action, productId: v.productId || null, announcementId: v.announcementId || null, buttonText: v.buttonText, startsOn: v.startsOn, endsOn: v.endsOn, isActive: v.isActive };
      const body =
        v.kind === "DESIGNED"
          ? { kind: "DESIGNED" as const, theme: v.theme, label: v.label, title: v.title, subtitle: v.subtitle, ...common }
          : { kind: "IMAGE" as const, altText: v.altText, ...common };
      const r = await saveBannerAction(gymSlug, { bannerId: banner?.bannerId, ...body });
      if (!r.ok) {
        setErrors(Object.fromEntries(Object.entries(r.fieldErrors ?? {}).map(([k, m]) => [k, m?.[0] ?? ""])));
        return void toast.error(r.error);
      }
      if (v.kind === "IMAGE" && chosen) {
        const fd = new FormData();
        fd.set("bannerId", r.data.id);
        fd.set("file", chosen);
        const up = await uploadBannerImageAction(gymSlug, fd);
        if (!up.ok) toast.error(`Saved, but the image failed: ${up.error}`);
      }
      toast.success("Banner saved.");
      setErrors({});
      setOpen(false);
      if (!banner) {
        setV(NEW);
        setPicked(null);
      }
      router.refresh();
    });
  };

  return (
    <>
      {banner ? (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            // Start from the saved banner every time, not from an earlier, cancelled edit.
            setV(banner);
            setErrors({});
            setPicked(null);
            setOpen(true);
          }}
          aria-label={`Edit ${banner.name}`}
        >
          <Pencil aria-hidden /> Edit
        </Button>
      ) : (
        <Button onClick={() => setOpen(true)}>
          <Plus aria-hidden /> Add banner
        </Button>
      )}
      <Dialog open={open} onOpenChange={(o) => !pending && setOpen(o)}>
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
          <form onSubmit={submit} noValidate className="grid gap-4">
            <DialogHeader>
              <DialogTitle>{banner ? "Edit banner" : "Add banner"}</DialogTitle>
              <DialogDescription>Every member sees it on the app&apos;s home screen. Up to {BANNER_LIMITS.maxActive} can be on at once.</DialogDescription>
            </DialogHeader>

            <fieldset className="flex flex-wrap gap-4 text-sm">
              <legend className="sr-only">Banner type</legend>
              {(["DESIGNED", "IMAGE"] as const).map((k) => (
                <label key={k} className="flex items-center gap-2">
                  <input type="radio" name={id("kind")} checked={v.kind === k} onChange={() => set("kind", k)} />
                  {k === "DESIGNED" ? "Designed for me" : "My image"}
                </label>
              ))}
            </fieldset>

            <BannerPreview {...v} imageSrc={picked ?? banner?.imageUrl ?? null} brandColor={brandColor} />

            <div className="grid gap-4 sm:grid-cols-2">
              {v.kind === "DESIGNED" ? (
                <>
                  <div className="grid gap-2">
                    <Label htmlFor={id("label")}>Label (optional)</Label>
                    <Input id={id("label")} value={v.label} maxLength={BANNER_LIMITS.label} placeholder="New, This week, Offer" onChange={(e) => set("label", e.target.value)} aria-invalid={!!errors.label} />
                    {err("label")}
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor={id("theme")}>Colour</Label>
                    <NativeSelect id={id("theme")} value={v.theme} onChange={(e) => set("theme", e.target.value as BannerTheme)}>
                      {BANNER_THEMES.map((t) => (
                        <option key={t} value={t}>
                          {BANNER_THEME_LABELS[t]}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="grid gap-2 sm:col-span-2">
                    <Label htmlFor={id("title")}>Title</Label>
                    <Input id={id("title")} value={v.title} maxLength={BANNER_LIMITS.title} onChange={(e) => set("title", e.target.value)} aria-invalid={!!errors.title} />
                    {err("title")}
                  </div>
                  <div className="grid gap-2 sm:col-span-2">
                    <Label htmlFor={id("subtitle")}>Line (optional)</Label>
                    <Input id={id("subtitle")} value={v.subtitle} maxLength={BANNER_LIMITS.subtitle} onChange={(e) => set("subtitle", e.target.value)} aria-invalid={!!errors.subtitle} />
                    {err("subtitle")}
                  </div>
                </>
              ) : (
                <>
                  <div className="grid gap-2 sm:col-span-2">
                    <Label htmlFor={id("file")}>Image</Label>
                    <Input id={id("file")} ref={file} type="file" accept="image/jpeg,image/png,image/webp" onChange={pick} aria-invalid={!!errors.file} />
                    <p className="text-xs text-muted-foreground">JPEG, PNG or WebP up to 2 MB. Wide images work best (2.4 : 1). No personal details of members.</p>
                    {err("file")}
                  </div>
                  <div className="grid gap-2 sm:col-span-2">
                    <Label htmlFor={id("alt")}>Description for screen readers</Label>
                    <Input id={id("alt")} value={v.altText} maxLength={BANNER_LIMITS.alt} placeholder="Whey protein, 20% off this week" onChange={(e) => set("altText", e.target.value)} aria-invalid={!!errors.altText} />
                    {err("altText")}
                  </div>
                </>
              )}

              <div className="grid gap-2">
                <Label htmlFor={id("action")}>When tapped</Label>
                <NativeSelect id={id("action")} value={v.action} onChange={(e) => set("action", e.target.value as BannerAction)}>
                  {actions.map((a) => (
                    <option key={a} value={a}>
                      {BANNER_ACTION_LABELS[a]}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              {v.action === "PRODUCT" && (
                <div className="grid gap-2">
                  <Label htmlFor={id("product")}>Product</Label>
                  <NativeSelect id={id("product")} value={v.productId} onChange={(e) => set("productId", e.target.value)} aria-invalid={!!errors.productId}>
                    <option value="">Choose a product</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </NativeSelect>
                  {err("productId")}
                </div>
              )}
              {v.action === "ANNOUNCEMENT" && (
                <div className="grid gap-2">
                  <Label htmlFor={id("announcement")}>Announcement</Label>
                  <NativeSelect id={id("announcement")} value={v.announcementId} onChange={(e) => set("announcementId", e.target.value)} aria-invalid={!!errors.announcementId}>
                    <option value="">Choose an announcement</option>
                    {announcements.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </NativeSelect>
                  {err("announcementId")}
                </div>
              )}
              {v.action !== "NONE" && (
                <div className="grid gap-2">
                  <Label htmlFor={id("button")}>Button text (optional)</Label>
                  <Input id={id("button")} value={v.buttonText} maxLength={BANNER_LIMITS.button} onChange={(e) => set("buttonText", e.target.value)} aria-invalid={!!errors.buttonText} />
                  {err("buttonText")}
                </div>
              )}
              <div className="grid gap-2">
                <Label htmlFor={id("starts")}>Show from (optional)</Label>
                <Input id={id("starts")} type="date" value={v.startsOn} onChange={(e) => set("startsOn", e.target.value)} aria-invalid={!!errors.startsOn} />
                {err("startsOn")}
              </div>
              <div className="grid gap-2">
                <Label htmlFor={id("ends")}>Show until (optional)</Label>
                <Input id={id("ends")} type="date" value={v.endsOn} onChange={(e) => set("endsOn", e.target.value)} aria-invalid={!!errors.endsOn} />
                {err("endsOn")}
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" disabled={pending} onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending}>
                {pending && <Loader2 className="animate-spin" aria-hidden />} Save banner
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

import Link from "next/link";
import { builtinPhotoPath, FOOD_TYPE_LABELS, type FoodType } from "@/domain/diet";
import type { RowTone } from "@/domain/member-list";
import { gymBase } from "@/lib/gym-url";
import { cn } from "@/lib/utils";

/** Shared by the diet pages (server) and their client components. */

export const PLAN_STATUS: Record<"ACTIVE" | "DRAFT" | "ARCHIVED", { label: string; tone: RowTone }> = {
  ACTIVE: { label: "Active", tone: "good" },
  DRAFT: { label: "Draft", tone: "info" },
  ARCHIVED: { label: "Archived", tone: "neutral" },
};

/** The gym's own photo, else the built-in one, else none. */
export function foodPhotoSrc(gymSlug: string, f: { photoId: string | null; builtinKey: string | null }) {
  if (f.photoId) return `/api/g/${gymSlug}/files/${f.photoId}`;
  if (f.builtinKey) return builtinPhotoPath(f.builtinKey);
  return null;
}

export function FoodThumb({ src, name, className }: { src: string | null; name: string; className?: string }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" loading="lazy" className={cn("shrink-0 rounded-[10px] bg-muted object-cover", className)} />
  ) : (
    <span aria-hidden className={cn("grid shrink-0 place-items-center rounded-[10px] bg-muted text-sm font-semibold text-muted-foreground", className)}>
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

const TYPE_DOT: Record<FoodType, string> = { VEG: "border-emerald-600", EGG: "border-amber-500", NON_VEG: "border-red-600" };
const TYPE_FILL: Record<FoodType, string> = { VEG: "bg-emerald-600", EGG: "bg-amber-500", NON_VEG: "bg-red-600" };

/** The Indian food-label square: green veg, amber egg, red non-veg, with its name for screen readers. */
export function FoodTypeMark({ type, withLabel = false }: { type: FoodType; withLabel?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <span className={cn("grid size-3.5 place-items-center rounded-[3px] border-[1.5px] bg-background", TYPE_DOT[type])} aria-hidden>
        <span className={cn("size-1.5 rounded-full", TYPE_FILL[type])} />
      </span>
      <span className={withLabel ? undefined : "sr-only"}>{FOOD_TYPE_LABELS[type]}</span>
    </span>
  );
}

/** Diet plans | Food library, above both pages. */
export function DietTabs({ gymSlug, active, plans, foods }: { gymSlug: string; active: "plans" | "foods"; plans?: number; foods?: number }) {
  const base = `${gymBase(gymSlug)}/diet`;
  const tab = (key: "plans" | "foods", href: string, label: string, count?: number) => (
    <Link
      href={href}
      aria-current={active === key ? "page" : undefined}
      className={cn("-mb-px border-b-2 px-1 pb-2.5 text-sm font-medium", active === key ? "border-foreground text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}
    >
      {label}
      {count !== undefined && <span className="ml-1.5 tabular-nums text-muted-foreground">{count}</span>}
    </Link>
  );
  return (
    <nav aria-label="Diet" className="mb-6 flex gap-6 border-b">
      {tab("plans", base, "Diet plans", plans)}
      {tab("foods", `${base}/foods`, "Food library", foods)}
    </nav>
  );
}

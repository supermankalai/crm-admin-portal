import { cn, initials } from "@/lib/utils";

/** Member photo (served through the tenant-checked file route) or initials. */
export function MemberAvatar({
  name,
  gymSlug,
  photoFileId,
  size = "md",
  shape = "circle",
}: {
  name: string;
  gymSlug: string;
  photoFileId?: string | null;
  size?: "sm" | "md" | "lg" | "xl";
  /** "square": the rounded tiles of the members split view. */
  shape?: "circle" | "square";
}) {
  const cls = { sm: "size-8 text-xs", md: "size-10 text-[13px]", lg: "size-20 text-xl", xl: "size-[72px] text-2xl" }[size];
  const round = shape === "circle" ? "rounded-full" : size === "xl" || size === "lg" ? "rounded-[22px]" : "rounded-xl";
  if (photoFileId) {
    // eslint-disable-next-line @next/next/no-img-element -- private, auth-checked image; not for the public image optimiser
    return <img src={`/api/g/${gymSlug}/files/${photoFileId}`} alt={`Photo of ${name}`} className={cn("shrink-0 object-cover", round, cls)} />;
  }
  return (
    <span className={cn("flex shrink-0 items-center justify-center bg-muted font-semibold text-secondary-foreground", round, cls)} aria-hidden>
      {initials(name)}
    </span>
  );
}

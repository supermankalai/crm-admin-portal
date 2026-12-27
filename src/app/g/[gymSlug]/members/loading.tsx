import { Skeleton } from "@/components/ui/skeleton";

/** Shown in the right panel while a member (or the overview) loads; the list stays in place. */
export default function MemberPanelLoading() {
  return (
    <div className="rounded-[22px] border bg-card p-7 shadow-card" aria-busy="true" aria-label="Loading">
      <div className="flex items-center gap-5">
        <Skeleton className="size-[72px] rounded-[22px]" />
        <div className="grid flex-1 gap-3">
          <Skeleton className="h-8 w-1/2" />
          <Skeleton className="h-4 w-3/4" />
        </div>
      </div>
      <Skeleton className="mt-7 h-9 w-2/3" />
      <div className="mt-7 flex items-center gap-6">
        <Skeleton className="size-[120px] rounded-full" />
        <div className="grid flex-1 gap-3">
          <Skeleton className="h-4 w-1/4" />
          <Skeleton className="h-6 w-1/2" />
        </div>
      </div>
      <Skeleton className="mt-8 h-28" />
    </div>
  );
}

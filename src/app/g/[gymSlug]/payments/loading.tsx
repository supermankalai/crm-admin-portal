import { Skeleton } from "@/components/ui/skeleton";

/** Payments, invoices and online purchases while they load: header, tabs, summary and table. */
export default function PaymentsLoading() {
  return (
    <div className="grid gap-6" aria-busy="true" aria-label="Loading">
      <div className="grid gap-2">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-80" />
      </div>
      <Skeleton className="h-10 w-72" />
      <div className="rounded-[22px] border bg-card p-7 shadow-card">
        <Skeleton className="h-8 w-96 max-w-full rounded-full" />
        <div className="mt-7 grid gap-8 lg:grid-cols-2">
          <div className="grid content-start gap-3">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-14 w-56" />
            <Skeleton className="mt-3 h-10 w-80 max-w-full" />
          </div>
          <div className="grid content-start gap-4">
            <Skeleton className="h-3 rounded-full" />
            <Skeleton className="h-16" />
          </div>
        </div>
      </div>
      <Skeleton className="h-80 rounded-[22px]" />
    </div>
  );
}

import type { Metadata } from "next";
import { Clock, Inbox, Mail, Phone } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { Segmented } from "@/components/ui/segmented";
import { formatDateTime } from "@/domain/dates";
import { requirePlatformAdmin } from "@/server/platform/guard";
import { listDemoRequests, type DemoRequestStatus } from "@/server/services/demo-requests";
import { CopyButton } from "../trial-requests/request-actions";
import { DemoStatusButton } from "./demo-actions";

export const metadata: Metadata = { title: "Demo requests" };

const TABS: { key: DemoRequestStatus; label: string }[] = [
  { key: "NEW", label: "To call" },
  { key: "CONTACTED", label: "Contacted" },
];

const TZ = "Asia/Kolkata";

/** People who pressed "Book a demo": call them to fix a time, then mark them contacted. */
export default async function DemoRequestsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const admin = await requirePlatformAdmin();
  const sp = await searchParams;
  const status = TABS.find((t) => t.key === sp.status)?.key ?? "NEW";
  const { rows, counts } = await listDemoRequests(admin.id, status);

  return (
    <>
      <PageHeader title="Demo requests" description="People who asked for a demo from the website. Call them at the time they chose to fix a slot, then mark them contacted." />
      <div className="mb-4">
        <Segmented label="Request status" active={status} items={TABS.map((t) => ({ key: t.key, label: t.label, href: `/admin/demo-requests?status=${t.key}`, count: counts[t.key] ?? 0 }))} />
      </div>
      {rows.length === 0 ? (
        <div className="rounded-[22px] border bg-card shadow-card">
          <EmptyState
            icon={<Inbox />}
            title={status === "NEW" ? "Nobody to call" : "Nothing here"}
            description={status === "NEW" ? "Requests from the Book a demo page appear here." : undefined}
          />
        </div>
      ) : (
        <ul aria-label="Demo requests" className="grid gap-3">
          {rows.map((r) => (
            <li key={r.id} className="grid animate-rise-in gap-3 rounded-[22px] border bg-card p-5 shadow-card sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="grid min-w-0 gap-1">
                  <p className="flex flex-wrap items-center gap-2 font-semibold">
                    {r.gymName}
                    <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">{r.city}</span>
                  </p>
                  <p className="flex flex-wrap items-center gap-x-3 text-sm">
                    <span className="font-medium">{r.contactName}</span>
                    <span className="inline-flex items-center gap-1">
                      <Phone className="size-3.5 text-muted-foreground" aria-hidden />
                      <a href={`tel:${r.phone.replace(/\s+/g, "")}`} className="select-all underline-offset-4 hover:underline">
                        {r.phone}
                      </a>
                      <CopyButton value={r.phone} label="Phone number" />
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Mail className="size-3.5 text-muted-foreground" aria-hidden />
                      <span className="select-all">{r.email}</span>
                      <CopyButton value={r.email} label="Email" />
                    </span>
                  </p>
                  <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                    <Clock className="size-3.5" aria-hidden />
                    Best time: {r.bestTime.toLowerCase()}. Asked {formatDateTime(r.createdAt, TZ)}.
                    {r.contactedAt && ` Contacted ${formatDateTime(r.contactedAt, TZ)}${r.contactedBy ? ` by ${r.contactedBy.name}` : ""}.`}
                  </p>
                </div>
                <DemoStatusButton requestId={r.id} status={r.status} />
              </div>
              {r.message && <p className="rounded-[14px] bg-foreground/[0.035] px-3.5 py-2.5 text-sm whitespace-pre-wrap">{r.message}</p>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

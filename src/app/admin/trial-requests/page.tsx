import type { Metadata } from "next";
import Link from "next/link";
import { Inbox, Phone } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { LinkTabs } from "@/components/link-tabs";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { formatDateTime } from "@/domain/dates";
import { requirePlatformAdmin } from "@/server/platform/guard";
import { listTrialRequests, type TrialRequestStatus } from "@/server/services/signup";
import { ApproveButton, CopyButton, RejectButton } from "./request-actions";

export const metadata: Metadata = { title: "Trial requests" };

const TABS: { key: TrialRequestStatus; label: string }[] = [
  { key: "PENDING", label: "Waiting for review" },
  { key: "APPROVED", label: "Approved, not set up yet" },
  { key: "COMPLETED", label: "Set up" },
  { key: "REJECTED", label: "Rejected" },
  { key: "UNCONFIRMED", label: "Email not confirmed" },
];

const TRIAL_TZ = "Asia/Kolkata";

/** Free trial requests: review and approve (emails a sign-up link) or reject. Nothing is created before approval. */
export default async function TrialRequestsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const admin = await requirePlatformAdmin();
  const sp = await searchParams;
  const status = (TABS.find((t) => t.key === sp.status)?.key ?? "PENDING") as TrialRequestStatus;
  const { rows, counts } = await listTrialRequests(admin.id, status);
  const now = new Date().getTime();

  return (
    <>
      <PageHeader
        title="Trial requests"
        description="People asking to start a free trial. They confirm their email first; then you approve (we email them a single-use link to set up their gym, and the 14-day trial starts then) or reject."
      />
      <div className="mb-4">
        <LinkTabs label="Request status" active={status} tabs={TABS.map((t) => ({ key: t.key, label: t.label, href: `/admin/trial-requests?status=${t.key}`, count: counts[t.key] ?? 0 }))} />
      </div>
      {status === "UNCONFIRMED" && rows.length > 0 && (
        <p className="mb-3 text-sm text-muted-foreground">These people haven&apos;t clicked the confirmation link yet, so their email may be wrong. They can&apos;t be approved until they confirm; unconfirmed requests lapse after 24 hours.</p>
      )}
      {rows.length === 0 ? (
        <Card>
          <EmptyState icon={<Inbox />} title={status === "PENDING" ? "Nothing waiting for review" : "Nothing here"} description={status === "PENDING" ? "Confirmed requests from the sign-up page appear here." : undefined} />
        </Card>
      ) : (
        <div className="grid gap-3">
          {rows.map((r) => {
            const linkExpired = r.status === "APPROVED" && r.tokenExpiresAt && r.tokenExpiresAt.getTime() < now;
            return (
              <Card key={r.id}>
                <CardContent className="grid gap-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="grid min-w-0 gap-1">
                      <p className="flex flex-wrap items-center gap-2 font-semibold">
                        <Link href={`/admin/trial-requests/${r.id}`} className="text-primary underline-offset-4 hover:underline">
                          {r.gymName}
                        </Link>
                        <Badge variant="info">{r.plan.name}</Badge>
                        {r.requestedByUserId && <Badge variant="secondary">Existing customer</Badge>}
                        {r.internalNote && <Badge variant="outline">Has notes</Badge>}
                      </p>
                      <p className="flex flex-wrap items-center gap-x-2 text-sm">
                        <span className="font-medium">{r.contactName}</span>
                        <span className="inline-flex items-center">
                          <span className="select-all">{r.email}</span>
                          <CopyButton value={r.email} label="Email" />
                        </span>
                        {r.phone && (
                          <span className="inline-flex items-center gap-1">
                            <Phone className="size-3.5 text-muted-foreground" aria-hidden />
                            <span className="select-all">{r.phone}</span>
                            <CopyButton value={r.phone} label="Phone number" />
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {[r.city, r.membersRange && `${r.membersRange} members`, r.locations && `${r.locations} branch${r.locations === 1 ? "" : "es"}`].filter(Boolean).join(" · ")}
                        {" · "}
                        {r.status === "PENDING" && r.confirmedAt ? `confirmed ${formatDateTime(r.confirmedAt, TRIAL_TZ)}` : `asked ${formatDateTime(r.createdAt, TRIAL_TZ)}`}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {(r.status === "PENDING" || r.status === "APPROVED") && (
                        <>
                          <ApproveButton requestId={r.id} gymName={r.gymName} contactName={r.contactName} resend={r.status === "APPROVED"} />
                          <RejectButton requestId={r.id} gymName={r.gymName} />
                        </>
                      )}
                      <Link href={`/admin/trial-requests/${r.id}`} className="text-sm text-primary underline-offset-4 hover:underline">
                        Details
                      </Link>
                    </div>
                  </div>
                  {r.message && <p className="rounded-md bg-muted px-3 py-2 text-sm whitespace-pre-wrap">{r.message}</p>}
                  {r.status === "APPROVED" && (
                    <p className={linkExpired ? "text-xs text-amber-700 dark:text-amber-400" : "text-xs text-muted-foreground"}>
                      {linkExpired ? "The sign-up link has expired. Send a new one." : `Sign-up link valid until ${formatDateTime(r.tokenExpiresAt!, TRIAL_TZ)}.`}
                    </p>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}

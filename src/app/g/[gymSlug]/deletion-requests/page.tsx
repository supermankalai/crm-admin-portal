import { gymBase } from "@/lib/gym-url";
import type { CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, UserX } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { StatusDot } from "@/components/status-dot";
import { formatDateTime } from "@/domain/dates";
import { listDeletionRequests } from "@/server/services/deletion-requests";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { RequestActions } from "./request-actions";

export const metadata: Metadata = { title: "Deletion requests" };

const STATUS = { REQUESTED: { label: "Waiting", tone: "warn" }, COMPLETED: { label: "Erased", tone: "neutral" }, REJECTED: { label: "Rejected", tone: "bad" } } as const;

/** Members' requests (from the app) to delete their account and personal data. */
export default async function DeletionRequestsPage({ params }: { params: Promise<{ gymSlug: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "members.delete")) return <AccessDenied what="deletion requests" />;
  const requests = await listDeletionRequests(ctx);
  const canWrite = ctx.access.writable && !ctx.supportSessionId;
  const tz = ctx.gym.timezone;

  return (
    <>
      <Link href={`${gymBase(ctx.gym.slug)}/members`} className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Members
      </Link>
      <PageHeader title="Deletion requests" description="Members can ask, from the app, for their account and personal data to be deleted. Please handle each request promptly." />
      {requests.length === 0 ? (
        <div className="rounded-[22px] border bg-card shadow-card">
          <EmptyState icon={<UserX />} title="No requests" description="Requests from the member app appear here, and owners and managers get a notification." />
        </div>
      ) : (
        <ul aria-label="Deletion requests" className="grid max-w-3xl gap-3">
          {requests.map((r, i) => (
            <li key={r.id} className="animate-row-in rounded-[22px] border bg-card p-5 shadow-card sm:p-6" style={{ "--i": i } as CSSProperties}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="grid gap-1">
                    <h2 className="type-section">
                      {r.status === "COMPLETED" ? (
                        r.member.name
                      ) : (
                        <Link href={`${gymBase(ctx.gym.slug)}/members/${r.member.id}`} className="underline-offset-4 hover:underline">
                          {r.member.name}
                        </Link>
                      )}{" "}
                      <span className="text-sm font-normal text-muted-foreground tabular-nums">{r.member.memberNumber}</span>
                    </h2>
                    <p className="text-[13px] text-muted-foreground">
                      Requested {formatDateTime(r.createdAt, tz)}.
                      {r.resolvedAt && ` ${STATUS[r.status].label} ${formatDateTime(r.resolvedAt, tz)}${r.resolvedBy ? ` by ${r.resolvedBy}` : ""}.`}
                    </p>
                  </div>
                  <StatusDot tone={STATUS[r.status].tone}>{STATUS[r.status].label}</StatusDot>
                </div>
              <div className="mt-4 grid gap-3 empty:hidden">
                {r.reason && (
                  <p className="text-sm">
                    <span className="font-medium">Their reason: </span>
                    {r.reason}
                  </p>
                )}
                {r.resolutionNote && <p className="text-sm text-muted-foreground">Note: {r.resolutionNote}</p>}
                {r.status === "REQUESTED" && canWrite && <RequestActions gymSlug={ctx.gym.slug} requestId={r.id} memberName={r.member.name} />}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

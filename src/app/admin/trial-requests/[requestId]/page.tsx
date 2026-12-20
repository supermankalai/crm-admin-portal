import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/domain/dates";
import { NotFoundError } from "@/server/errors";
import { requirePlatformAdmin } from "@/server/platform/guard";
import { getTrialRequest } from "@/server/services/signup";
import { ApproveButton, CopyButton, NoteForm, RejectButton } from "../request-actions";

export const metadata: Metadata = { title: "Trial request" };

const TZ = "Asia/Kolkata";

const STATUS: Record<string, { label: string; variant: "info" | "warning" | "success" | "secondary" | "danger" }> = {
  UNCONFIRMED: { label: "Email not confirmed", variant: "secondary" },
  PENDING: { label: "Waiting for review", variant: "warning" },
  APPROVED: { label: "Approved, not set up yet", variant: "info" },
  COMPLETED: { label: "Set up", variant: "success" },
  REJECTED: { label: "Rejected", variant: "danger" },
};

const EVENTS: Record<string, string> = {
  "trial_request.create": "Request sent",
  "trial_request.confirm": "Email confirmed",
  "trial_request.approve": "Approved, sign-up link emailed",
  "trial_request.resend": "New sign-up link sent",
  "trial_request.reminder": "Reminder sent with a fresh link",
  "trial_request.reject": "Rejected",
  "trial_request.note": "Notes updated",
  "gym.signup": "Gym set up, trial started",
};

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-0.5 sm:grid-cols-[10rem_1fr] sm:gap-3">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-sm">{children || <span className="text-muted-foreground">—</span>}</dd>
    </div>
  );
}

/** Everything about one trial request: who, what, what's happened, and the decision. */
export default async function TrialRequestPage({ params }: { params: Promise<{ requestId: string }> }) {
  const admin = await requirePlatformAdmin();
  const { requestId } = await params;
  const { request: r, history } = await getTrialRequest(admin.id, requestId).catch((error: unknown) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  const s = STATUS[r.status];
  const now = new Date().getTime();

  return (
    <>
      <Link href={`/admin/trial-requests?status=${r.status}`} className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Trial requests
      </Link>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{r.gymName}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <Badge variant={s.variant}>{s.label}</Badge>
            <Badge variant="info">{r.plan.name} plan</Badge>
            {r.requestedBy && <Badge variant="secondary">Existing customer</Badge>}
          </p>
        </div>
        {(r.status === "PENDING" || r.status === "APPROVED") && (
          <div className="flex flex-wrap gap-2">
            <ApproveButton requestId={r.id} gymName={r.gymName} contactName={r.contactName} resend={r.status === "APPROVED"} />
            <RejectButton requestId={r.id} gymName={r.gymName} />
          </div>
        )}
        {r.status === "COMPLETED" && r.gymId && (
          <Link href={`/admin/gyms/${r.gymId}`} className="text-sm text-primary underline-offset-4 hover:underline">
            Open the gym
          </Link>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_22rem] [&>*]:min-w-0">
        <div className="grid content-start gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Contact</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-3">
                <Row label="Name">{r.contactName}</Row>
                <Row label="Email">
                  <span className="inline-flex items-center">
                    <span className="select-all">{r.email}</span>
                    <CopyButton value={r.email} label="Email" />
                    {r.confirmedAt && <Badge variant="success" className="ml-1">Confirmed</Badge>}
                  </span>
                </Row>
                <Row label="Mobile">
                  {r.phone && (
                    <span className="inline-flex items-center">
                      <span className="select-all">{r.phone}</span>
                      <CopyButton value={r.phone} label="Phone number" />
                    </span>
                  )}
                </Row>
                {r.requestedBy && <Row label="Account">{`${r.requestedBy.name} (${r.requestedBy.email}), already a customer`}</Row>}
              </dl>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Gym</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-3">
                <Row label="Name">{r.gymName}</Row>
                <Row label="Web address">
                  <span className="font-mono">/g/{r.slug}</span>
                </Row>
                <Row label="City">{r.city}</Row>
                <Row label="Members (roughly)">{r.membersRange}</Row>
                <Row label="Branches">{r.locations}</Row>
                <Row label="Time zone, currency">{`${r.timezone}, ${r.currency}`}</Row>
                <Row label="Plan">{r.plan.name}</Row>
                <Row label="Heard about us">{r.heardFrom}</Row>
                <Row label="Their message">{r.message && <span className="whitespace-pre-wrap">{r.message}</span>}</Row>
              </dl>
            </CardContent>
          </Card>

          {(r.status === "APPROVED" || r.status === "REJECTED") && (
            <Card>
              <CardHeader>
                <CardTitle>Decision</CardTitle>
              </CardHeader>
              <CardContent>
                <dl className="grid gap-3">
                  <Row label="Reviewed">{r.reviewedAt && `${formatDateTime(r.reviewedAt, TZ)}${r.reviewedBy ? ` by ${r.reviewedBy.name}` : ""}`}</Row>
                  {r.status === "REJECTED" && <Row label="Reason sent">{r.decisionNote}</Row>}
                  {r.status === "APPROVED" && (
                    <Row label="Sign-up link">
                      {r.tokenExpiresAt && r.tokenExpiresAt.getTime() < now ? (
                        <span className="text-amber-700 dark:text-amber-400">Expired. Send a new one.</span>
                      ) : (
                        `Valid until ${formatDateTime(r.tokenExpiresAt!, TZ)}`
                      )}
                      {r.reminderSentAt && <span className="block text-xs text-muted-foreground">Reminder sent {formatDateTime(r.reminderSentAt, TZ)}</span>}
                    </Row>
                  )}
                </dl>
              </CardContent>
            </Card>
          )}
        </div>

        <div className="grid content-start gap-4">
          <Card>
            <CardHeader>
              <CardTitle>History</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="grid gap-3 border-l pl-4 text-sm">
                {history.map((h) => (
                  <li key={h.id} className="relative">
                    <span className="absolute top-1.5 -left-[1.3rem] size-2 rounded-full bg-primary" aria-hidden />
                    <p className="font-medium">{EVENTS[h.action] ?? h.action}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(h.at, TZ)}
                      {h.by && ` · ${h.by}`}
                    </p>
                  </li>
                ))}
              </ol>
              {r.ip && <p className="mt-3 text-xs text-muted-foreground">Sent from IP {r.ip}</p>}
            </CardContent>
          </Card>
          <Card>
            <CardContent>
              <NoteForm requestId={r.id} note={r.internalNote} />
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}

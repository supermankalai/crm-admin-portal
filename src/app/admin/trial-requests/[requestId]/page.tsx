import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Panel } from "@/components/panel";
import { StatusDot } from "@/components/status-dot";
import type { RowTone } from "@/domain/member-list";
import { formatDateTime } from "@/domain/dates";
import { NotFoundError } from "@/server/errors";
import { requirePlatformAdmin } from "@/server/platform/guard";
import { getTrialRequest } from "@/server/services/signup";
import { ApproveButton, CopyButton, NoteForm, RejectButton } from "../request-actions";

export const metadata: Metadata = { title: "Trial request" };

const TZ = "Asia/Kolkata";

const STATUS: Record<string, { label: string; tone: RowTone }> = {
  UNCONFIRMED: { label: "Email not confirmed", tone: "neutral" },
  PENDING: { label: "Waiting for review", tone: "warn" },
  APPROVED: { label: "Approved, not set up yet", tone: "info" },
  COMPLETED: { label: "Set up", tone: "good" },
  REJECTED: { label: "Rejected", tone: "bad" },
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
      <dd className="min-w-0 text-sm">{children || <span className="text-muted-foreground">Not given</span>}</dd>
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
          <h1 className="type-title">{r.gymName}</h1>
          <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <StatusDot tone={s.tone} className="mr-1 text-sm">
              {s.label}
            </StatusDot>
            <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">{r.plan.name} plan</span>
            {r.requestedBy && <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">Existing customer</span>}
          </p>
        </div>
        {(r.status === "PENDING" || r.status === "APPROVED") && (
          <div className="flex flex-wrap gap-2">
            <ApproveButton requestId={r.id} gymName={r.gymName} contactName={r.contactName} resend={r.status === "APPROVED"} />
            <RejectButton requestId={r.id} gymName={r.gymName} />
          </div>
        )}
        {r.status === "COMPLETED" && r.gymId && (
          <Link href={`/admin/gyms/${r.gymId}`} className="text-sm font-medium underline-offset-4 hover:underline">
            Open the gym
          </Link>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_22rem] [&>*]:min-w-0">
        <div className="grid content-start gap-4">
          <Panel title="Contact" className="animate-rise-in">
              <dl className="grid gap-3">
                <Row label="Name">{r.contactName}</Row>
                <Row label="Email">
                  <span className="inline-flex items-center">
                    <span className="select-all">{r.email}</span>
                    <CopyButton value={r.email} label="Email" />
                    {r.confirmedAt && (
                      <StatusDot tone="good" className="ml-1">
                        Confirmed
                      </StatusDot>
                    )}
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
          </Panel>

          <Panel title="Gym" className="animate-rise-in">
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
          </Panel>

          {(r.status === "APPROVED" || r.status === "REJECTED") && (
            <Panel title="Decision" className="animate-rise-in">
                <dl className="grid gap-3">
                  <Row label="Reviewed">{r.reviewedAt && `${formatDateTime(r.reviewedAt, TZ)}${r.reviewedBy ? ` by ${r.reviewedBy.name}` : ""}`}</Row>
                  {r.status === "REJECTED" && <Row label="Reason sent">{r.decisionNote}</Row>}
                  {r.status === "APPROVED" && (
                    <Row label="Sign-up link">
                      {r.tokenExpiresAt && r.tokenExpiresAt.getTime() < now ? (
                        <span className="text-warn-text">Expired. Send a new one.</span>
                      ) : (
                        `Valid until ${formatDateTime(r.tokenExpiresAt!, TZ)}`
                      )}
                      {r.reminderSentAt && <span className="block text-xs text-muted-foreground">Reminder sent {formatDateTime(r.reminderSentAt, TZ)}</span>}
                    </Row>
                  )}
                </dl>
            </Panel>
          )}
        </div>

        <div className="grid content-start gap-4">
          <Panel title="History" className="animate-rise-in">
              <ol aria-label="Request history" className="grid gap-3 border-l pl-4 text-sm">
                {history.map((h) => (
                  <li key={h.id} className="relative">
                    <span className="absolute top-1.5 -left-[1.3rem] size-2 rounded-full bg-foreground ring-4 ring-card" aria-hidden />
                    <p className="font-medium">{EVENTS[h.action] ?? h.action}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(h.at, TZ)}
                      {h.by && `, ${h.by}`}
                    </p>
                  </li>
                ))}
              </ol>
              {r.ip && <p className="mt-3 text-xs text-muted-foreground">Sent from IP {r.ip}</p>}
          </Panel>
          <Panel className="animate-rise-in">
            <NoteForm requestId={r.id} note={r.internalNote} />
          </Panel>
        </div>
      </div>
    </>
  );
}

import type { Metadata } from "next";
import type { CSSProperties } from "react";
import { Megaphone } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/panel";
import { formatDateTime } from "@/domain/dates";
import { AUDIENCE_LABELS } from "@/lib/validation/announcements";
import { listGymAnnouncements } from "@/server/services/announcements";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { cn } from "@/lib/utils";
import { AnnouncementForm, DeleteAnnouncementButton } from "./announcement-form";

export const metadata: Metadata = { title: "Announcements" };

export default async function AnnouncementsPage({ params }: { params: Promise<{ gymSlug: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "announcements.manage")) return <AccessDenied what="announcements" />;
  const items = await listGymAnnouncements(ctx);
  const canWrite = ctx.access.writable && !ctx.supportSessionId;

  return (
    <>
      <PageHeader title="Announcements" description="News for your members' app and your staff: opening hours, events, class changes." />
      <div className={cn("grid items-start gap-4 [&>*]:min-w-0", canWrite && "lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]")}>
        {canWrite && (
          <Panel title="New announcement" description="Appears in the app at once. Phones with alerts on get a notification with the title." className="lg:sticky lg:top-6">
            <AnnouncementForm gymSlug={ctx.gym.slug} />
          </Panel>
        )}
        <Panel title="Sent" description={items.length > 0 ? `${items.length} ${items.length === 1 ? "announcement" : "announcements"}, newest first.` : undefined}>
          {items.length === 0 ? (
            <EmptyState icon={<Megaphone />} title="No announcements yet" description="Your first announcement will show up here and in the members' app." />
          ) : (
            <ul className="-my-4 divide-y">
              {items.map((a, i) => (
                <li key={a.id} className="grid animate-row-in gap-2 py-4" style={{ "--i": Math.min(i, 12) } as CSSProperties}>
                  <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                    <div className="grid min-w-0 gap-0.5">
                      <h3 className="text-[15px] font-semibold">{a.title}</h3>
                      <p className="text-xs text-muted-foreground">
                        {formatDateTime(a.publishedAt, ctx.gym.timezone)}, by {a.createdBy.user.name}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="inline-flex rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium whitespace-nowrap">{AUDIENCE_LABELS[a.audience]}</span>
                      {canWrite && <DeleteAnnouncementButton gymSlug={ctx.gym.slug} id={a.id} title={a.title} />}
                    </div>
                  </div>
                  <p className="text-sm whitespace-pre-wrap text-foreground/85">{a.body}</p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}

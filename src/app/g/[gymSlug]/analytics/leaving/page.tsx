import Link from "next/link";
import { MessageCircle, Phone } from "lucide-react";
import { Chip, KpiGrid } from "@/components/analytics/parts";
import { openAnalytics, type AnalyticsSearch } from "@/components/analytics/analytics-page";
import { EmptyState } from "@/components/empty-state";
import { MemberAvatar } from "@/components/members/member-avatar";
import { Panel } from "@/components/panel";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { LEAVING_ENDS_WITHIN_DAYS, LEAVING_NO_VISIT_DAYS } from "@/domain/analytics";
import { formatDate } from "@/domain/dates";
import { gymBase } from "@/lib/gym-url";
import { CONTACTED_DAYS, listLeaving } from "@/server/services/analytics/leaving";
import { MarkContacted } from "./mark-contacted";

type Search = AnalyticsSearch & { risk?: string };

export default async function LikelyToLeave({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<Search> }) {
  const page = await openAnalytics(params, searchParams, "analytics/leaving", "Likely to leave");
  if (!page.ok) return page.node;
  const { ctx, base, header } = page;
  const sp = await searchParams;
  const risk = sp.risk === "high" || sp.risk === "medium" ? sp.risk : "all";
  const r = await listLeaving(ctx);
  const rows = risk === "all" ? r.rows : r.rows.filter((x) => x.level === risk);
  const when = (d: string) => formatDate(d, ctx.gym.timezone);

  return (
    <>
      {header({
        title: "Likely to leave",
        description: "Members whose visits have stopped or dropped. Call them before they go.",
        period: false,
        exports: [{ label: "Export", href: `/api/g/${ctx.gym.slug}/analytics/leaving` }],
      })}
      <div className="grid gap-6">
        <KpiGrid
          columns={3}
          items={[
            { label: "Likely to leave", value: String(r.counts.all), note: `${r.counts.toContact} not contacted in the last ${CONTACTED_DAYS} days` },
            { label: "High", value: String(r.counts.high), note: `No visit in ${LEAVING_NO_VISIT_DAYS} days or more, and the membership ends within ${LEAVING_ENDS_WITHIN_DAYS} days` },
            { label: "Medium", value: String(r.counts.medium), note: "Visits halved or worse, compared with the 30 days before" },
          ]}
        />
        <Panel
          body="flush"
          title="Who to call"
          action={
            <Segmented
              label="Risk"
              items={[
                { key: "all", label: "All", count: r.counts.all, href: base },
                { key: "high", label: "High", count: r.counts.high, href: `${base}?risk=high` },
                { key: "medium", label: "Medium", count: r.counts.medium, href: `${base}?risk=medium` },
              ]}
              active={risk}
            />
          }
        >
          {rows.length === 0 ? (
            <EmptyState title="Nobody to call" description="No member with a membership in use has stopped coming or halved their visits." />
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Member</TableHead>
                  <TableHead>Plan</TableHead>
                  <TableHead>Last visit</TableHead>
                  <TableHead className="text-right">Visits, last 30 days</TableHead>
                  <TableHead className="text-right">30 days before</TableHead>
                  <TableHead>Risk</TableHead>
                  <TableHead className="text-right">Reach out</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((m) => (
                  <TableRow key={m.memberId} className={m.contactedAt ? "opacity-60" : undefined}>
                    <TableCell>
                      <Link href={`${gymBase(ctx.gym.slug)}/members/${m.memberId}`} className="flex items-center gap-3 hover:underline">
                        <MemberAvatar name={m.name} gymSlug={ctx.gym.slug} photoFileId={m.photoFileId} />
                        <span className="grid">
                          <span className="font-medium">{m.name}</span>
                          <span className="text-xs text-muted-foreground">{m.number}</span>
                        </span>
                      </Link>
                    </TableCell>
                    <TableCell>
                      <span className="grid">
                        <span>{m.plan}</span>
                        <span className="text-xs text-muted-foreground">{m.endsInDays === 0 ? "Ends today" : `Ends ${when(m.endDate)}, in ${m.endsInDays} ${m.endsInDays === 1 ? "day" : "days"}`}</span>
                      </span>
                    </TableCell>
                    <TableCell>{m.lastVisit ? `${when(m.lastVisit)} (${m.daysSinceVisit} days ago)` : "Never"}</TableCell>
                    <TableCell className="text-right tabular-nums font-semibold">{m.visitsNow}</TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">{m.visitsBefore}</TableCell>
                    <TableCell>
                      <Chip tone={m.level === "high" ? "bad" : "warn"}>{m.level === "high" ? "High" : "Medium"}</Chip>
                    </TableCell>
                    <TableCell>
                      <span className="flex items-center justify-end gap-1">
                        {m.whatsappUrl && (
                          <Button asChild size="sm" variant="outline">
                            <a href={m.whatsappUrl} target="_blank" rel="noreferrer">
                              <MessageCircle aria-hidden /> WhatsApp
                            </a>
                          </Button>
                        )}
                        {m.phone && (
                          <Button asChild size="sm" variant="outline">
                            <a href={`tel:${m.phone}`}>
                              <Phone aria-hidden /> Call
                            </a>
                          </Button>
                        )}
                        {m.contactedAt ? (
                          <span className="px-2 text-xs text-muted-foreground">Contacted {formatDate(m.contactedAt, ctx.gym.timezone)}</span>
                        ) : (
                          <MarkContacted gymSlug={ctx.gym.slug} memberId={m.memberId} name={m.name} />
                        )}
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Panel>
        <p className="text-xs text-muted-foreground">
          WhatsApp opens a ready &quot;we miss you&quot; message; nothing is sent by itself. Marking someone contacted moves them to the end of the list for {CONTACTED_DAYS} days.
        </p>
      </div>
    </>
  );
}

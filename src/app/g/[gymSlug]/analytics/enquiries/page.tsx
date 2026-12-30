import { BarList, KpiGrid } from "@/components/analytics/parts";
import { openAnalytics, type AnalyticsSearch } from "@/components/analytics/analytics-page";
import { EmptyState } from "@/components/empty-state";
import { Panel } from "@/components/panel";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatMoneyWhole } from "@/domain/money";
import { enquiriesAnalytics } from "@/server/services/analytics/enquiries";

export default async function AnalyticsEnquiries({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<AnalyticsSearch> }) {
  const page = await openAnalytics(params, searchParams, "analytics/enquiries", "Enquiries");
  if (!page.ok) return page.node;
  const { ctx, range, header } = page;
  const r = await enquiriesAnalytics(ctx, range);
  const money = (v: number) => formatMoneyWhole(v, ctx.gym.currency);
  const [enq, trial, came, joined] = r.funnel;

  return (
    <>
      {header({ title: "Enquiries", description: undefined })}
      {r.total === 0 ? (
        <EmptyState title="No enquiries in this period" description="Enquiries added in Grow, or from your join form and Meta lead ads, show here." />
      ) : (
        <div className="grid gap-6">
          <KpiGrid
            items={[
              { label: "Enquiries", value: String(enq.n), note: "Added in this period" },
              { label: "Booked a trial", value: String(trial.n), note: trial.step === null ? undefined : `${trial.step}% of enquiries` },
              { label: "Came for the trial", value: String(came.n), note: came.step === null ? undefined : `${came.step}% of booked trials` },
              { label: "Joined", value: String(joined.n), note: `${r.joinedPct}% of enquiries${r.averageDaysToJoin !== null ? `; ${r.averageDaysToJoin} days on average from enquiry to joining` : ""}` },
            ]}
          />
          <div className="grid gap-6 xl:grid-cols-2">
            <Panel title="From enquiry to member">
              <BarList rows={r.funnel.map((f) => ({ key: f.key, label: f.label, value: f.n }))} />
            </Panel>
            <Panel title="Why enquiries were lost" description="The reason staff picked when they closed an enquiry as lost.">
              {r.lost.length === 0 ? <p className="text-sm text-muted-foreground">No enquiry from this period was closed as lost.</p> : <BarList rows={r.lost.map((l) => ({ key: l.reason, label: l.label, value: l.n }))} />}
            </Panel>
          </div>
          <Panel title="Where enquiries came from" description="Meta ad spend is for the whole period, from your connected ad account." body="flush">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Source</TableHead>
                  <TableHead className="text-right">Enquiries</TableHead>
                  <TableHead className="text-right">Joined</TableHead>
                  <TableHead className="text-right">Joined, as a share</TableHead>
                  <TableHead className="text-right">Ad spend</TableHead>
                  <TableHead className="text-right">Cost a member</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {r.sources.map((s) => (
                  <TableRow key={s.label}>
                    <TableCell>{s.label}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.enquiries}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.joined}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.joinedPct === null ? "—" : `${s.joinedPct}%`}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.spendMinor === null ? "—" : money(s.spendMinor)}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.costPerMemberMinor === null ? "—" : money(s.costPerMemberMinor)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Panel>
          <Panel title="By staff" description="Enquiries assigned to each person, and the calls and WhatsApp messages they logged in this period." body="flush">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Staff</TableHead>
                  <TableHead className="text-right">Enquiries</TableHead>
                  <TableHead className="text-right">Joined</TableHead>
                  <TableHead className="text-right">Calls and messages logged</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {r.staff.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell>
                      <span className="grid">
                        <span>{s.name}</span>
                        {s.role && <span className="text-xs text-muted-foreground">{s.role}</span>}
                      </span>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{s.enquiries}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.joined}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.touches}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Panel>
        </div>
      )}
    </>
  );
}

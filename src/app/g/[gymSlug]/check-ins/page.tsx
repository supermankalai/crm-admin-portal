import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Download, DoorOpen, Search } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { EmptyState } from "@/components/empty-state";
import { FigureStrip } from "@/components/figure-strip";
import { PageHeader } from "@/components/layout/page-header";
import { MemberAvatar } from "@/components/members/member-avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { addDays, fromDateString, type DateString } from "@/domain/dates";
import { DOOR_HOW_LABELS, DOOR_HOWS, DOOR_RESULT_LABELS, DOOR_RESULTS, doorRange, hourRangeLabel, shiftDoorRange, type DoorHow, type DoorResult } from "@/domain/door-log";
import { gymBase } from "@/lib/gym-url";
import { cn } from "@/lib/utils";
import { countDoorLog, doorLocations, doorSummary, listDoorLog, type DoorRow } from "@/server/services/door-log";
import { todayFor } from "@/server/services/members/shared";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { BranchSelect } from "./branch-select";

export const metadata: Metadata = { title: "Check-ins" };

type Search = { from?: string; to?: string; result?: string; how?: string; loc?: string; q?: string; show?: string; pick?: string };

const STEP = 100;

/** A query string from the set values only. */
function qs(params: Record<string, string | undefined>): string {
  const s = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1])).toString();
  return s ? `?${s}` : "";
}

const dayName = (d: DateString) => new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(fromDateString(d));

function rangeLabel(from: DateString, to: DateString, today: DateString): string {
  if (from === to) return from === today ? `Today, ${dayName(from)}` : from === addDays(today, -1) ? `Yesterday, ${dayName(from)}` : dayName(from);
  return `${dayName(from)} – ${dayName(to)}`;
}

/** Every arrival at the door (let in or turned away), the fuller view behind the Desk's "At the door". */
export default async function CheckInsPage({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<Search> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "checkin.perform")) return <AccessDenied what="check-ins" />;
  const sp = await searchParams;
  const today = todayFor(ctx);
  const range = doorRange(sp.from, sp.to, today);
  const result: DoorResult = (DOOR_RESULTS as readonly string[]).includes(sp.result ?? "") ? (sp.result as DoorResult) : "all";
  const how: DoorHow = (DOOR_HOWS as readonly string[]).includes(sp.how ?? "") ? (sp.how as DoorHow) : "all";
  const q = (sp.q ?? "").trim().slice(0, 100);
  const show = Math.min(500, Math.max(STEP, Math.floor(Number(sp.show) / STEP) * STEP || STEP));
  const locations = await doorLocations(ctx);
  const loc = locations.some((l) => l.id === sp.loc) ? sp.loc : undefined;
  const filter = { ...range, result, how, locationId: loc, q: q || undefined };
  const [summary, list, total] = await Promise.all([doorSummary(ctx, { ...range, locationId: loc }), listDoorLog(ctx, filter, { take: show }), countDoorLog(ctx, filter)]);

  const slug = ctx.gym.slug;
  const base = gymBase(slug);
  const page = `${base}/check-ins`;
  // What stays in the address as the filters change.
  const keep = {
    from: range.from === today && range.to === today ? undefined : range.from,
    to: range.from === today && range.to === today ? undefined : range.to,
    result: result === "all" ? undefined : result,
    how: how === "all" ? undefined : how,
    loc,
    q: q || undefined,
  };
  const href = (over: Partial<Record<keyof typeof keep | "show" | "pick", string | undefined>>) => `${page}${qs({ ...keep, ...over })}`;
  const at = (from: DateString, to: DateString) => (from === today && to === today ? { from: undefined, to: undefined } : { from, to });
  const prev = shiftDoorRange(range, -1, today);
  const next = shiftDoorRange(range, 1, today);
  const quick = [
    { key: "today", label: "Today", from: today, to: today },
    { key: "yday", label: "Yesterday", from: addDays(today, -1), to: addDays(today, -1) },
    { key: "week", label: "Last 7 days", from: addDays(today, -6), to: today },
  ];
  const picking = sp.pick === "1" || !quick.some((r) => r.from === range.from && r.to === range.to);
  const activeQuick = picking ? "pick" : quick.find((r) => r.from === range.from && r.to === range.to)!.key;
  const canExport = hasPermission(ctx, "reports.export") && !!ctx.plan?.features.csvExport;
  const canSell = hasPermission(ctx, "payments.record") && ctx.access.writable && !ctx.supportSessionId;
  const oneDay = range.from === range.to;
  const s = summary;
  const reasons = [s.byReason.expired && `${s.byReason.expired} expired`, s.byReason.frozen && `${s.byReason.frozen} frozen`, s.byReason.none && `${s.byReason.none} no membership`].filter(Boolean).join(" · ");

  return (
    <>
      <PageHeader
        title="Check-ins"
        description="Every arrival at the door, newest first: fingerprint, QR and desk check-ins."
        actions={
          canExport &&
          total > 0 && (
            <Button asChild variant="outline">
              <a href={`/api/g/${slug}/check-ins/export${qs({ from: range.from, to: range.to, result: keep.result, how: keep.how, loc, q: keep.q })}`} download>
                <Download aria-hidden /> Export
              </a>
            </Button>
          )
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1.5">
          <Button asChild variant="outline" size="icon" aria-label="Earlier">
            <Link href={prev ? href({ ...at(prev.from, prev.to) }) : page}>
              <ChevronLeft aria-hidden />
            </Link>
          </Button>
          <span className="min-w-44 text-center text-[15px] font-semibold tabular-nums" aria-live="polite">
            {rangeLabel(range.from, range.to, today)}
          </span>
          {next ? (
            <Button asChild variant="outline" size="icon" aria-label="Later">
              <Link href={href({ ...at(next.from, next.to) })}>
                <ChevronRight aria-hidden />
              </Link>
            </Button>
          ) : (
            <Button variant="outline" size="icon" aria-label="Later" disabled>
              <ChevronRight aria-hidden />
            </Button>
          )}
        </div>
        <Segmented
          label="Period"
          items={[...quick.map((r) => ({ key: r.key, label: r.label, href: href({ ...at(r.from, r.to) }) })), { key: "pick", label: "Pick dates", href: href({ pick: "1" }) }]}
          active={activeQuick}
        />
        {picking && (
          <form key={`${range.from}-${range.to}`} action={page} className="flex flex-wrap items-center gap-2">
            {Object.entries({ result: keep.result, how: keep.how, loc, q: keep.q }).map(([k, v]) => v && <input key={k} type="hidden" name={k} value={v} />)}
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              From <Input type="date" name="from" defaultValue={range.from} max={today} className="w-40" />
            </label>
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              To <Input type="date" name="to" defaultValue={range.to} max={today} className="w-40" />
            </label>
            <Button type="submit" variant="outline">
              Show
            </Button>
          </form>
        )}
      </div>

      <FigureStrip
        className="mb-6"
        items={[
          { label: "Visits", value: String(s.visits), hint: `${s.members} ${s.members === 1 ? "member" : "different members"} let in`, lead: true },
          { label: "Let in", value: <span className="text-good-text">{s.allowed}</span>, hint: `${s.byMethod.biometric} fingerprint · ${s.byMethod.qr} QR · ${s.byMethod.desk} desk` },
          { label: "Turned away", value: <span className={s.denied ? "text-bad-text" : undefined}>{s.denied}</span>, hint: reasons || "Nobody was turned away" },
          { label: "Busiest hour", value: s.busiest ? hourRangeLabel(s.busiest.hour) : "–", hint: s.busiest ? `${s.busiest.count} ${s.busiest.count === 1 ? "visit" : "visits"}` : "No visits yet" },
        ]}
      />

      <section className="overflow-hidden rounded-[22px] border bg-card shadow-card">
        <div className="flex flex-wrap items-center gap-3 border-b px-4 py-3.5 sm:px-5">
          <Segmented label="Result" items={DOOR_RESULTS.map((r) => ({ key: r, label: DOOR_RESULT_LABELS[r], href: href({ result: r === "all" ? undefined : r }) }))} active={result} className="min-w-0 shrink" />
          <Segmented label="How they came in" items={DOOR_HOWS.map((h) => ({ key: h, label: DOOR_HOW_LABELS[h], href: href({ how: h === "all" ? undefined : h }) }))} active={how} className="min-w-0 shrink" />
          <form key={`${loc ?? ""}-${q}`} action={page} className="ml-auto flex flex-wrap items-center gap-2">
            {Object.entries({ from: keep.from, to: keep.to, result: keep.result, how: keep.how }).map(([k, v]) => v && <input key={k} type="hidden" name={k} value={v} />)}
            {locations.length > 1 && <BranchSelect value={loc ?? ""} locations={locations} />}
            <label className="relative">
              <span className="sr-only">Search check-ins</span>
              <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input name="q" defaultValue={q} placeholder="Name, phone or member ID" className="w-56 pl-9" />
            </label>
          </form>
        </div>

        {list.rows.length === 0 ? (
          <EmptyState
            icon={<DoorOpen />}
            title={q ? "Nobody matches that search" : result === "out" ? "Nobody was turned away" : "No check-ins here"}
            description={q || result !== "all" || how !== "all" ? "Try another filter." : "Arrivals from your attendance devices, QR scans and desk check-ins show up here."}
          />
        ) : (
          <Table className="min-w-[820px]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-5">{oneDay ? "Time" : "When"}</TableHead>
                <TableHead>Member</TableHead>
                <TableHead>How</TableHead>
                <TableHead>Result</TableHead>
                <TableHead>Membership now</TableHead>
                <TableHead className="pr-5">
                  <span className="sr-only">Action</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.rows.map((r) => (
                <DoorTableRow key={r.id} r={r} slug={slug} base={base} timeZone={ctx.gym.timezone} oneDay={oneDay} canSell={canSell} />
              ))}
            </TableBody>
          </Table>
        )}

        {list.rows.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3">
            <span className="text-xs text-muted-foreground tabular-nums">
              Showing {list.rows.length} of {total}
            </span>
            {list.nextCursor && show >= 500 && <span className="text-xs text-muted-foreground">Showing the newest 500. Pick fewer days, or export for the rest.</span>}
            {list.nextCursor && show < 500 && (
              <Button asChild variant="outline" size="sm">
                <Link href={href({ show: String(show + STEP) })} scroll={false}>
                  Show more
                </Link>
              </Button>
            )}
          </div>
        )}
      </section>
    </>
  );
}

function DoorTableRow({ r, slug, base, timeZone, oneDay, canSell }: { r: DoorRow; slug: string; base: string; timeZone: string; oneDay: boolean; canSell: boolean }) {
  const when = new Intl.DateTimeFormat("en-IN", oneDay ? { hour: "numeric", minute: "2-digit", timeZone } : { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone }).format(r.at);
  const profile = `${base}/members/${r.member.id}`;
  const sell = `${base}/payments/sell?memberId=${r.member.id}`;
  const action =
    r.note.action === "collect"
      ? { label: "Collect", href: profile }
      : r.note.action === "renew" && canSell
        ? { label: "Renew", href: sell }
        : r.note.action === "sell" && canSell
          ? { label: "Sell plan", href: sell }
          : null;
  const allowed = r.result === "ALLOWED";
  return (
    <TableRow>
      <TableCell className="pl-5 whitespace-nowrap text-muted-foreground tabular-nums">
        <time dateTime={r.at.toISOString()}>{when}</time>
      </TableCell>
      <TableCell>
        <div className="flex items-center gap-2.5">
          <MemberAvatar name={r.member.name} gymSlug={slug} photoFileId={r.member.photoFileId} />
          <div className="min-w-0">
            <Link href={profile} className="block truncate font-semibold underline-offset-4 hover:underline">
              {r.member.name}
            </Link>
            <span className="text-xs text-muted-foreground tabular-nums">{r.member.memberNumber}</span>
          </div>
        </div>
      </TableCell>
      <TableCell className="whitespace-nowrap text-muted-foreground">
        {r.how}
        <span className="block text-xs">{r.location}</span>
      </TableCell>
      <TableCell>
        <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap", allowed ? "bg-good/10 text-good-text" : "bg-bad/10 text-bad-text")}>
          <span aria-hidden>{allowed ? "✓" : "✕"}</span>
          {r.resultText}
        </span>
      </TableCell>
      <TableCell>
        <span className="block">{r.plan ?? "No plan"}</span>
        <span className={cn("text-xs", r.note.tone === "warn" ? "font-semibold text-warn-text" : "text-muted-foreground")}>{r.note.text}</span>
      </TableCell>
      <TableCell className="pr-5 text-right">
        {action && (
          <Button asChild variant="outline" size="sm">
            <Link href={action.href}>{action.label}</Link>
          </Button>
        )}
      </TableCell>
    </TableRow>
  );
}

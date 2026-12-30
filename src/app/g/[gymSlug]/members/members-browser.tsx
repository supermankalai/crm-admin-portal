"use client";

import Link from "next/link";
import { useRouter, useSearchParams, useSelectedLayoutSegments } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowDownUp, ArrowLeft, Check, ChevronLeft, ChevronRight, Download, Loader2, MoreHorizontal, Plus, Search, SlidersHorizontal, Upload, Users, UserX, X } from "lucide-react";
import { toast } from "sonner";
import { MemberAvatar } from "@/components/members/member-avatar";
import { StatusDot } from "@/components/status-dot";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { NativeSelect } from "@/components/ui/native-select";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/domain/dates";
import { memberFilterItems } from "@/lib/member-filters";
import { MEMBER_JOINED_FILTERS, MEMBER_LAST_VISIT_FILTERS, MEMBER_STATUS_FILTERS, type MemberJoinedFilter, type MemberLastVisitFilter, type MemberStatusFilter } from "@/lib/validation/members";
import { cn } from "@/lib/utils";
import type { BrowserList } from "@/server/services/members/browser";
import type { FilterCounts } from "@/server/services/members/overview";
import { listMembersAction } from "./actions";

type Sort = "recent" | "name" | "number";
type Status = MemberStatusFilter | "all";
/** The Filter panel's choices; "" is "any". */
type More = { planId: string; lastVisit: MemberLastVisitFilter | ""; joined: MemberJoinedFilter | ""; trainerId: string };
type Filters = { q: string; status: Status; sort: Sort; page: number } & More;

const SORTS: { key: Sort; label: string }[] = [
  { key: "recent", label: "Newest first" },
  { key: "name", label: "Name (A–Z)" },
  { key: "number", label: "Member number" },
];
const LAST_VISIT_LABELS: Record<MemberLastVisitFilter, string> = { "14": "Not in 14 days", "30": "Not in 30 days", never: "Never visited" };
const JOINED_LABELS: Record<MemberJoinedFilter, string> = { month: "This month", "90": "Last 90 days" };
const NO_MORE: More = { planId: "", lastVisit: "", joined: "", trainerId: "" };
/** Rows that rise in one after another; the rest appear at once. */
const STAGGERED = 12;

function readFilters(sp: URLSearchParams | null): Filters {
  const get = (k: string) => (sp?.get(k) ?? "").trim();
  const status = get("status");
  const sort = get("sort");
  const page = Number(get("page"));
  const lastVisit = get("lastVisit");
  const joined = get("joined");
  return {
    q: get("q").slice(0, 100),
    status: (MEMBER_STATUS_FILTERS as readonly string[]).includes(status) ? (status as MemberStatusFilter) : "all",
    sort: SORTS.some((s) => s.key === sort) ? (sort as Sort) : "recent",
    page: Number.isInteger(page) && page > 1 ? page : 1,
    planId: get("planId").slice(0, 64),
    lastVisit: (MEMBER_LAST_VISIT_FILTERS as readonly string[]).includes(lastVisit) ? (lastVisit as MemberLastVisitFilter) : "",
    joined: (MEMBER_JOINED_FILTERS as readonly string[]).includes(joined) ? (joined as MemberJoinedFilter) : "",
    trainerId: get("trainerId").slice(0, 64),
  };
}

/** The filters as query parameters, defaults left out. */
function toParams(f: Filters, { page = true } = {}): URLSearchParams {
  const qs = new URLSearchParams();
  if (f.q) qs.set("q", f.q);
  if (f.status !== "all") qs.set("status", f.status);
  if (f.sort !== "recent") qs.set("sort", f.sort);
  if (page && f.page > 1) qs.set("page", String(f.page));
  for (const k of ["planId", "lastVisit", "joined", "trainerId"] as const) if (f[k]) qs.set(k, f[k]);
  return qs;
}

const withQuery = (path: string, qs: URLSearchParams) => (qs.size ? `${path}?${qs}` : path);
const keyOf = (f: Filters) => toParams(f).toString();
const DEFAULT_KEY = "";
const moreCount = (f: More) => [f.planId, f.lastVisit, f.joined, f.trainerId].filter(Boolean).length;

export function MembersBrowser({
  gymSlug,
  base,
  title,
  initial,
  counts,
  options,
  canCreate,
  canImport,
  canExport,
  sellBase,
  deletionRequests,
  children,
}: {
  gymSlug: string;
  base: string;
  title: string;
  initial: BrowserList;
  counts: FilterCounts;
  options: { plans: { id: string; name: string }[]; trainers: { id: string; name: string }[] };
  canCreate: boolean;
  canImport: boolean;
  canExport: boolean;
  /** Where "Sell or renew" goes, when the user may record payments. */
  sellBase: string | null;
  deletionRequests: { count: number; href: string } | null;
  children: ReactNode;
}) {
  const segment = useSelectedLayoutSegments()[0] ?? null;
  // The Pending column: for staff who can see payments (the Has dues chip has a count for them).
  const showDues = counts.dues !== null;
  const mode = segment === null ? "index" : segment === "new" ? "new" : segment === "import" ? "import" : "member";
  const router = useRouter();

  const searchParams = useSearchParams();
  const [start] = useState(() => readFilters(searchParams));
  const [query, setQuery] = useState(start.q);
  const [filters, setFilters] = useState<Filters>(start);
  const [draft, setDraft] = useState<More>(start);
  const [panelOpen, setPanelOpen] = useState(false);
  const [list, setList] = useState<BrowserList | null>(keyOf(start) === DEFAULT_KEY ? initial : null);
  const [loading, setLoading] = useState(false);
  const [stagger, setStagger] = useState(true);
  const [listKey, setListKey] = useState(0);
  const latest = useRef(0);
  const loadedKey = useRef<string | null>(keyOf(start) === DEFAULT_KEY ? DEFAULT_KEY : null);
  const filtersRef = useRef(filters);
  const initialRef = useRef(initial);
  // Rows play their entrance when a chosen filter's results arrive, not on the click itself.
  const animateNext = useRef(false);

  const load = useCallback(
    async (f: Filters) => {
      const id = ++latest.current;
      setLoading(true);
      let r: Awaited<ReturnType<typeof listMembersAction>>;
      try {
        r = await listMembersAction(gymSlug, {
          q: f.q || undefined,
          status: f.status === "all" ? undefined : f.status,
          sort: f.sort,
          page: f.page,
          planId: f.planId || undefined,
          lastVisit: f.lastVisit || undefined,
          joined: f.joined || undefined,
          trainerId: f.trainerId || undefined,
        });
      } catch {
        r = { ok: false, error: "Couldn't load members. Check the connection and try again.", code: "network" };
      }
      if (id !== latest.current) return; // a newer search has started
      setLoading(false);
      if (!r.ok) {
        loadedKey.current = null; // choosing the same filter again retries
        return void toast.error(r.error);
      }
      if (animateNext.current) {
        animateNext.current = false;
        setStagger(true);
        setListKey((k) => k + 1);
      }
      setList(r.data);
    },
    [gymSlug]
  );

  // Typing waits for a short pause before searching (and goes back to the first page).
  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => (f.q === query.trim() ? f : { ...f, q: query.trim(), page: 1 })), 200);
    return () => clearTimeout(t);
  }, [query]);

  // Fetch whenever the filters change (once per distinct set).
  useEffect(() => {
    filtersRef.current = filters;
    const key = keyOf(filters);
    if (loadedKey.current === key) return;
    loadedKey.current = key;
    void load(filters);
  }, [filters, load]);

  // The layout re-renders after a change on the server (a member added, edited or deleted).
  useEffect(() => {
    if (initialRef.current === initial) return;
    initialRef.current = initial;
    void load(filtersRef.current);
  }, [initial, load]);

  // A link to the list with other filters (the Desk's "See who", "Show in the list").
  useEffect(() => {
    if (mode !== "index") return;
    const f = readFilters(searchParams);
    if (keyOf(f) === keyOf(filtersRef.current)) return;
    setQuery(f.q);
    setDraft(f);
    animateNext.current = true;
    setFilters(f);
  }, [searchParams, mode]);

  // Keep the list's search in the address on the list page, without a page load.
  useEffect(() => {
    if (mode !== "index") return;
    const url = new URL(window.location.href);
    url.search = toParams(filters).toString();
    if (url.href !== window.location.href) window.history.replaceState(null, "", url);
  }, [filters, mode]);

  const choose = (patch: Partial<Filters>) => {
    animateNext.current = true;
    setFilters((f) => ({ ...f, page: 1, ...patch }));
  };

  // Another member, a new member or the import: a page of its own, with the way back to the list.
  if (mode !== "index") {
    return (
      <div>
        {mode !== "import" && (
          <Link href={withQuery(base, toParams(filters))} className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" aria-hidden /> {title}
          </Link>
        )}
        {children}
      </div>
    );
  }

  const empty = counts.all === 0 && counts.trial === 0;
  const chips = memberFilterItems(counts, filters.status);
  const applied = moreCount(filters);
  const planName = options.plans.find((p) => p.id === filters.planId)?.name;
  const trainerName = options.trainers.find((t) => t.id === filters.trainerId)?.name;
  const appliedChips: { key: keyof More; label: string }[] = [];
  if (filters.planId) appliedChips.push({ key: "planId", label: `Plan: ${planName ?? "removed plan"}` });
  if (filters.lastVisit) appliedChips.push({ key: "lastVisit", label: `Last visit: ${LAST_VISIT_LABELS[filters.lastVisit].toLowerCase()}` });
  if (filters.joined) appliedChips.push({ key: "joined", label: `Joined: ${JOINED_LABELS[filters.joined].toLowerCase()}` });
  if (filters.trainerId) appliedChips.push({ key: "trainerId", label: `Trainer: ${trainerName ?? "removed trainer"}` });
  const exportHref = withQuery(`/api/g/${gymSlug}/members/export`, toParams(filters, { page: false }));
  const total = list?.total ?? counts.all;
  const from = list && list.rows.length > 0 ? (list.page - 1) * list.pageSize + 1 : 0;
  const to = list ? from + list.rows.length - (list.rows.length > 0 ? 1 : 0) : 0;

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex items-baseline gap-3.5">
          <h1 className="type-title">{title}</h1>
          <span className="type-fig text-[1.75rem] text-muted-foreground">{total.toLocaleString("en-IN")}</span>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {deletionRequests && (
            <Button asChild variant="outline">
              <Link href={deletionRequests.href}>
                <UserX aria-hidden /> {deletionRequests.count === 1 ? "1 deletion request" : `${deletionRequests.count} deletion requests`}
              </Link>
            </Button>
          )}
          <Button
            variant="outline"
            aria-expanded={panelOpen}
            aria-controls="member-filters"
            onClick={() => {
              setDraft(filters);
              setPanelOpen((o) => !o);
            }}
            className={cn(applied > 0 && "border-foreground/25 bg-accent")}
          >
            <SlidersHorizontal aria-hidden /> Filter
            {applied > 0 && (
              <span className="grid h-5 min-w-5 place-items-center rounded-full bg-brand px-1.5 text-[11px] font-semibold text-white tabular-nums" aria-label={`${applied} applied`}>
                {applied}
              </span>
            )}
          </Button>
          {canImport && (
            <Button asChild variant="outline">
              <Link href={`${base}/import`}>
                <Upload aria-hidden /> Import
              </Link>
            </Button>
          )}
          {canExport && (
            <Button asChild variant="outline">
              <a href={exportHref} download>
                <Download aria-hidden /> Export
              </a>
            </Button>
          )}
          {canCreate && (
            <Button asChild>
              <Link href={`${base}/new`}>
                <Plus aria-hidden /> Add member
              </Link>
            </Button>
          )}
        </div>
      </div>

      {panelOpen && (
        <form
          id="member-filters"
          aria-label="Filter members"
          className="animate-rise-in mb-5 grid gap-4 rounded-[22px] border bg-card p-5 shadow-card sm:grid-cols-2 xl:grid-cols-[repeat(4,minmax(0,1fr))_auto]"
          onSubmit={(e) => {
            e.preventDefault();
            choose(draft);
            setPanelOpen(false);
          }}
        >
          <label className="grid gap-1.5 text-sm font-medium">
            Plan
            <NativeSelect value={draft.planId} onChange={(e) => setDraft((d) => ({ ...d, planId: e.target.value }))}>
              <option value="">Any plan</option>
              {options.plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </NativeSelect>
          </label>
          <label className="grid gap-1.5 text-sm font-medium">
            Last visit
            <NativeSelect value={draft.lastVisit} onChange={(e) => setDraft((d) => ({ ...d, lastVisit: e.target.value as More["lastVisit"] }))}>
              <option value="">Any time</option>
              {MEMBER_LAST_VISIT_FILTERS.map((k) => (
                <option key={k} value={k}>
                  {LAST_VISIT_LABELS[k]}
                </option>
              ))}
            </NativeSelect>
          </label>
          <label className="grid gap-1.5 text-sm font-medium">
            Joined
            <NativeSelect value={draft.joined} onChange={(e) => setDraft((d) => ({ ...d, joined: e.target.value as More["joined"] }))}>
              <option value="">Any time</option>
              {MEMBER_JOINED_FILTERS.map((k) => (
                <option key={k} value={k}>
                  {JOINED_LABELS[k]}
                </option>
              ))}
            </NativeSelect>
          </label>
          {options.trainers.length > 0 && (
            <label className="grid gap-1.5 text-sm font-medium">
              Trainer
              <NativeSelect value={draft.trainerId} onChange={(e) => setDraft((d) => ({ ...d, trainerId: e.target.value }))}>
                <option value="">Any trainer</option>
                {options.trainers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </NativeSelect>
            </label>
          )}
          <div className="flex items-end justify-end gap-2 sm:col-span-2 xl:col-span-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setDraft(NO_MORE);
                choose(NO_MORE);
                setPanelOpen(false);
              }}
            >
              Clear
            </Button>
            <Button type="submit">Show members</Button>
          </div>
        </form>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Segmented label={`Show ${title.toLowerCase()}`} items={chips} active={filters.status} onSelect={(key) => choose({ status: key as Status })} className="min-w-0" />
        <div className="ml-auto flex min-w-[260px] flex-1 items-center gap-2 sm:max-w-[380px]">
          <label className="flex h-[42px] min-w-0 flex-1 items-center gap-2 rounded-full border bg-card px-3.5 text-muted-foreground shadow-xs focus-within:ring-[3px] focus-within:ring-ring/40">
            <Search className="size-[18px] shrink-0" aria-hidden />
            <span className="sr-only">Search {title.toLowerCase()}</span>
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setStagger(false);
                setQuery(e.target.value);
              }}
              placeholder="Name, phone or member no."
              className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
            />
            {loading && <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden />}
          </label>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon" className="size-[42px] shrink-0 rounded-full" aria-label={`Sort: ${SORTS.find((s) => s.key === filters.sort)?.label}`}>
                <ArrowDownUp aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuLabel className="type-label text-muted-foreground">Sort by</DropdownMenuLabel>
              {SORTS.map((s) => (
                <DropdownMenuItem key={s.key} onSelect={() => choose({ sort: s.key })}>
                  <Check className={cn(s.key === filters.sort ? "opacity-100" : "opacity-0")} aria-hidden />
                  {s.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {appliedChips.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
          {appliedChips.map((c) => (
            <span key={c.key} className="inline-flex items-center gap-1 rounded-full border bg-card py-1 pr-1 pl-3 text-muted-foreground">
              {c.label}
              <button
                type="button"
                aria-label={`Remove ${c.label}`}
                onClick={() => {
                  setDraft((d) => ({ ...d, [c.key]: "" }));
                  choose({ [c.key]: "" });
                }}
                className="grid size-6 place-items-center rounded-full hover:bg-accent hover:text-foreground"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={() => {
              setDraft(NO_MORE);
              choose(NO_MORE);
            }}
            className="font-semibold underline-offset-4 hover:underline"
          >
            Clear filters
          </button>
        </div>
      )}

      <p className="sr-only" aria-live="polite">
        {list && !loading ? `${list.total} ${list.total === 1 ? "match" : "matches"}` : ""}
      </p>

      <section aria-label={`${title} list`} className="overflow-hidden rounded-[22px] border bg-card shadow-card">
        {list !== null && list.rows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-4 py-14 text-center">
            <Users className="size-7 text-muted-foreground" aria-hidden />
            {empty ? (
              <>
                <p className="font-medium">{title === "My clients" ? "No clients assigned to you yet" : "No members yet"}</p>
                <p className="text-sm text-muted-foreground">{title === "My clients" ? "A manager can assign members to you." : "Add your first member, or bring them in from a spreadsheet."}</p>
              </>
            ) : (
              <>
                <p className="font-medium">Nobody matches</p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setQuery("");
                    setDraft(NO_MORE);
                    choose({ q: "", status: "all", ...NO_MORE });
                  }}
                >
                  Show everyone
                </Button>
              </>
            )}
          </div>
        ) : (
          <Table key={listKey} className={cn("min-w-[960px] transition-opacity", loading && list && "opacity-55")}>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="h-11 pl-5">Member</TableHead>
                <TableHead>Phone</TableHead>
                <TableHead>Plan</TableHead>
                <TableHead>Ends</TableHead>
                <TableHead>Status</TableHead>
                {showDues && <TableHead className="text-right">Pending</TableHead>}
                <TableHead>Last visit</TableHead>
                <TableHead>Joined</TableHead>
                <TableHead className="w-12 pr-4">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list === null
                ? Array.from({ length: 8 }, (_, i) => (
                    <TableRow key={i} className="hover:bg-transparent">
                      <TableCell className="pl-5">
                        <span className="flex items-center gap-3">
                          <Skeleton className="size-10" />
                          <span className="grid gap-1.5">
                            <Skeleton className="h-3.5 w-32" />
                            <Skeleton className="h-3 w-16" />
                          </span>
                        </span>
                      </TableCell>
                      {Array.from({ length: showDues ? 7 : 6 }, (__, j) => (
                        <TableCell key={j}>
                          <Skeleton className="h-3.5 w-20" />
                        </TableCell>
                      ))}
                      <TableCell />
                    </TableRow>
                  ))
                : list.rows.map((r, i) => (
                    <TableRow
                      key={r.id}
                      className={cn("cursor-pointer", stagger && i < STAGGERED && "animate-row-in")}
                      style={{ "--i": i } as CSSProperties}
                      onClick={(e) => {
                        // The name is the link; the rest of the row opens the member too.
                        if ((e.target as HTMLElement).closest("a,button")) return;
                        router.push(`${base}/${r.id}`);
                      }}
                    >
                      <TableCell className="py-2.5 pl-5">
                        <Link href={`${base}/${r.id}`} className="flex items-center gap-3 rounded-lg focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none">
                          <MemberAvatar name={r.name} gymSlug={gymSlug} photoFileId={r.photoFileId} shape="square" />
                          <span className="min-w-0">
                            <span className="block max-w-[240px] truncate font-semibold">{r.name}</span>
                            <span className="block text-[12.5px] text-muted-foreground">{r.number}</span>
                          </span>
                        </Link>
                      </TableCell>
                      <TableCell className="text-muted-foreground tabular-nums">{r.phone ?? "—"}</TableCell>
                      <TableCell className="max-w-[180px] truncate">{r.plan ?? "—"}</TableCell>
                      <TableCell className="text-muted-foreground">{r.endDate ? formatDate(r.endDate) : "—"}</TableCell>
                      <TableCell>
                        <StatusDot tone={r.tone}>{r.status}</StatusDot>
                      </TableCell>
                      {showDues && (
                        <TableCell className={cn("text-right tabular-nums", r.pending ? "font-semibold text-bad-text" : "text-muted-foreground")}>{r.pending ?? "—"}</TableCell>
                      )}
                      <TableCell className="text-muted-foreground">{r.lastVisit ? formatDate(r.lastVisit) : "Never"}</TableCell>
                      <TableCell className="text-muted-foreground">{formatDate(r.joined)}</TableCell>
                      <TableCell className="pr-4 text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" className="size-8" aria-label={`More for ${r.name}`}>
                              <MoreHorizontal aria-hidden />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-48">
                            <DropdownMenuItem asChild>
                              <Link href={`${base}/${r.id}`}>Open profile</Link>
                            </DropdownMenuItem>
                            {sellBase && (
                              <DropdownMenuItem asChild>
                                <Link href={`${sellBase}?memberId=${r.id}`}>Sell or renew</Link>
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  ))}
            </TableBody>
          </Table>
        )}

        {list && list.total > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3 text-sm text-muted-foreground">
            <span className="tabular-nums">
              Showing {from.toLocaleString("en-IN")}–{to.toLocaleString("en-IN")} of {list.total.toLocaleString("en-IN")}
            </span>
            {list.pageCount > 1 && (
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" disabled={loading || list.page <= 1} onClick={() => choose({ page: list.page - 1 })}>
                  <ChevronLeft aria-hidden /> Previous
                </Button>
                <span className="tabular-nums">
                  Page {list.page} of {list.pageCount}
                </span>
                <Button variant="outline" size="sm" disabled={loading || list.page >= list.pageCount} onClick={() => choose({ page: list.page + 1 })}>
                  Next <ChevronRight aria-hidden />
                </Button>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

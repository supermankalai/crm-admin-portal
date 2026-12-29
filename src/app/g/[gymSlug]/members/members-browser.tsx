"use client";

import Link from "next/link";
import { useSearchParams, useSelectedLayoutSegments } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  ArrowDownUp,
  ArrowLeft,
  Check,
  CircleCheck,
  CircleDashed,
  CircleX,
  Fingerprint,
  Hourglass,
  Loader2,
  Plus,
  Search,
  Snowflake,
  Ticket,
  Upload,
  UserMinus,
  Users,
  UserX,
  type LucideIcon,
} from "lucide-react";
import { SideMenu, SideMenuMark, sideMenuItemClass } from "@/components/layout/side-menu";
import { toast } from "sonner";
import { MemberAvatar } from "@/components/members/member-avatar";
import { StatusDot } from "@/components/status-dot";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/skeleton";
import { MEMBER_STATUS_FILTERS, type MemberStatusFilter } from "@/lib/validation/members";
import { memberFilterItems } from "@/lib/member-filters";
import { cn } from "@/lib/utils";
import type { BrowserList } from "@/server/services/members/browser";
import type { FilterCounts } from "@/server/services/members/overview";
import { listMembersAction } from "./actions";

type Sort = "recent" | "name" | "number";
type Status = MemberStatusFilter | "all";
type Filters = { q: string; status: Status; sort: Sort };

const SORTS: { key: Sort; label: string }[] = [
  { key: "recent", label: "Newest first" },
  { key: "name", label: "Name (A–Z)" },
  { key: "number", label: "Member number" },
];
/** Each filter's mark in the left menu. */
const FILTER_ICONS: Record<string, LucideIcon> = {
  all: Users,
  active: CircleCheck,
  ending: Hourglass,
  expired: CircleX,
  frozen: Snowflake,
  none: CircleDashed,
  trial: Ticket,
  inactive: UserMinus,
  nofinger: Fingerprint,
};
/** Rows that rise in one after another; the rest appear at once. */
const STAGGERED = 12;

function readFilters(sp: URLSearchParams | null): Filters {
  const status = sp?.get("status") ?? "";
  const sort = sp?.get("sort") ?? "";
  return {
    q: (sp?.get("q") ?? "").trim().slice(0, 100),
    status: (MEMBER_STATUS_FILTERS as readonly string[]).includes(status) ? (status as MemberStatusFilter) : "all",
    sort: SORTS.some((s) => s.key === sort) ? (sort as Sort) : "recent",
  };
}

/** The list page with the current search, for the back link on phones. */
function listHref(base: string, f: Filters): string {
  const qs = new URLSearchParams();
  if (f.q) qs.set("q", f.q);
  if (f.status !== "all") qs.set("status", f.status);
  if (f.sort !== "recent") qs.set("sort", f.sort);
  const s = qs.toString();
  return s ? `${base}?${s}` : base;
}

const keyOf = (f: Filters) => `${f.q}|${f.status}|${f.sort}`;
const DEFAULT_KEY = keyOf({ q: "", status: "all", sort: "recent" });

export function MembersBrowser({
  gymSlug,
  base,
  title,
  initial,
  counts,
  canCreate,
  canImport,
  deletionRequests,
  children,
}: {
  gymSlug: string;
  base: string;
  title: string;
  initial: BrowserList;
  counts: FilterCounts;
  canCreate: boolean;
  canImport: boolean;
  deletionRequests: { count: number; href: string } | null;
  children: ReactNode;
}) {
  const segment = useSelectedLayoutSegments()[0] ?? null;
  const mode = segment === null ? "index" : segment === "new" ? "new" : segment === "import" ? "import" : "member";
  const selectedId = mode === "member" ? segment : null;

  const searchParams = useSearchParams();
  const [start] = useState(() => readFilters(searchParams));
  const [query, setQuery] = useState(start.q);
  const [filters, setFilters] = useState<Filters>(start);
  const [list, setList] = useState<BrowserList | null>(keyOf(start) === DEFAULT_KEY ? initial : null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [stagger, setStagger] = useState(true);
  const [listKey, setListKey] = useState(0);
  const latest = useRef(0);
  const loadedKey = useRef<string | null>(keyOf(start) === DEFAULT_KEY ? DEFAULT_KEY : null);
  const filtersRef = useRef(filters);
  const initialRef = useRef(initial);
  // Rows play their entrance when a chosen filter's results arrive, not on the click itself.
  const animateNext = useRef(false);

  const load = useCallback(
    async (f: Filters, page: number) => {
      const id = ++latest.current;
      if (page === 1) setLoading(true);
      else setLoadingMore(true);
      let r: Awaited<ReturnType<typeof listMembersAction>>;
      try {
        r = await listMembersAction(gymSlug, { q: f.q || undefined, status: f.status === "all" ? undefined : f.status, sort: f.sort, page });
      } catch {
        r = { ok: false, error: "Couldn't load members. Check the connection and try again.", code: "network" };
      }
      if (id !== latest.current) return; // a newer search has started
      setLoading(false);
      setLoadingMore(false);
      if (!r.ok) {
        if (page === 1) loadedKey.current = null; // choosing the same filter again retries
        return void toast.error(r.error);
      }
      const data = r.data;
      if (page === 1 && animateNext.current) {
        animateNext.current = false;
        setStagger(true);
        setListKey((k) => k + 1);
      }
      setList((prev) => (page === 1 || !prev ? data : { ...data, rows: [...prev.rows, ...data.rows] }));
    },
    [gymSlug]
  );

  // Typing waits for a short pause before searching.
  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => (f.q === query.trim() ? f : { ...f, q: query.trim() })), 200);
    return () => clearTimeout(t);
  }, [query]);

  // Fetch whenever the filters change (once per distinct set).
  useEffect(() => {
    filtersRef.current = filters;
    const key = keyOf(filters);
    if (loadedKey.current === key) return;
    loadedKey.current = key;
    void load(filters, 1);
  }, [filters, load]);

  // The layout re-renders after a change on the server (a member added, edited or deleted).
  useEffect(() => {
    if (initialRef.current === initial) return;
    initialRef.current = initial;
    void load(filtersRef.current, 1);
  }, [initial, load]);

  // A link to the list with other filters (the Desk's "See who", "Show in the list").
  useEffect(() => {
    if (mode !== "index") return;
    const f = readFilters(searchParams);
    if (keyOf(f) === keyOf(filtersRef.current)) return;
    setQuery(f.q);
    animateNext.current = true;
    setFilters(f);
  }, [searchParams, mode]);

  // Keep the list's search in the address on the list page, without a page load.
  useEffect(() => {
    if (mode !== "index") return;
    const url = new URL(window.location.href);
    const set = (k: string, v: string, empty: string) => (v && v !== empty ? url.searchParams.set(k, v) : url.searchParams.delete(k));
    set("q", filters.q, "");
    set("status", filters.status, "all");
    set("sort", filters.sort, "recent");
    if (url.href !== window.location.href) window.history.replaceState(null, "", url);
  }, [filters, mode]);

  const choose = (patch: Partial<Filters>) => {
    animateNext.current = true;
    setFilters((f) => ({ ...f, ...patch }));
  };

  const empty = counts.all === 0 && counts.trial === 0;
  const chips = memberFilterItems(counts, filters.status);
  const left = list ? list.total - list.rows.length : 0;

  return (
    <div>
      {mode !== "import" && (
        <div className={cn("mb-6 flex flex-wrap items-end justify-between gap-4", mode !== "index" && "hidden lg:flex")}>
          <div className="flex items-baseline gap-3.5">
            <h1 className="type-title">{title}</h1>
            <span className="type-fig text-[1.75rem] text-muted-foreground">{counts.all.toLocaleString("en-IN")}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {deletionRequests && (
              <Button asChild variant="outline" className="xl:hidden">
                <Link href={deletionRequests.href}>
                  <UserX aria-hidden /> {deletionRequests.count === 1 ? "1 deletion request" : `${deletionRequests.count} deletion requests`}
                </Link>
              </Button>
            )}
            {canImport && (
              <Button asChild variant="outline" className="xl:hidden">
                <Link href={`${base}/import`}>
                  <Upload aria-hidden /> Import from Excel
                </Link>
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
      )}

      <div
        className={cn(
          "grid items-start gap-6",
          mode !== "import" && "lg:grid-cols-[minmax(300px,380px)_minmax(0,1fr)] xl:grid-cols-[216px_minmax(300px,360px)_minmax(0,1fr)]"
        )}
      >
        {mode !== "import" && (
          <SideMenu label={`Show ${title.toLowerCase()}`} heading={title}>
            {chips.map((c) => {
              const Icon = FILTER_ICONS[c.key] ?? Users;
              const active = c.key === filters.status;
              return (
                <button key={c.key} type="button" aria-pressed={active} onClick={() => choose({ status: c.key as Status })} className={sideMenuItemClass(active)}>
                  <SideMenuMark active={active}>
                    <Icon strokeWidth={1.75} />
                  </SideMenuMark>
                  <span className="min-w-0 flex-1 truncate">{c.label}</span>
                  <span className="text-[13px] font-normal text-muted-foreground tabular-nums">{c.count.toLocaleString("en-IN")}</span>
                </button>
              );
            })}
            {(canImport || deletionRequests) && <hr className="mx-3 my-3 border-border" />}
            {canImport && (
              <Link href={`${base}/import`} className={sideMenuItemClass(false)}>
                <SideMenuMark active={false}>
                  <Upload strokeWidth={1.75} />
                </SideMenuMark>
                Import from Excel
              </Link>
            )}
            {deletionRequests && (
              <Link href={deletionRequests.href} className={sideMenuItemClass(false)}>
                <SideMenuMark active={false}>
                  <UserX strokeWidth={1.75} />
                </SideMenuMark>
                <span className="min-w-0 flex-1 truncate">Deletion requests</span>
                <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-semibold text-destructive tabular-nums">{deletionRequests.count}</span>
              </Link>
            )}
          </SideMenu>
        )}
        {mode !== "import" && (
          <section
            aria-label={`${title} list`}
            className={cn(
              "flex flex-col rounded-[22px] border bg-card p-3.5 shadow-card lg:sticky lg:top-[84px] lg:max-h-[calc(100svh-84px-128px)]",
              mode !== "index" && "hidden lg:flex"
            )}
          >
            <div className="flex shrink-0 items-center gap-2">
              <label className="flex h-[42px] min-w-0 flex-1 items-center gap-2 rounded-full bg-muted px-3.5 text-muted-foreground focus-within:ring-[3px] focus-within:ring-ring/40">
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

            <Segmented label={`Show ${title.toLowerCase()}`} items={chips} active={filters.status} onSelect={(key) => choose({ status: key as Status })} className="mt-3 mb-2 xl:hidden" />

            <p className="sr-only" aria-live="polite">
              {list && !loading ? `${list.total} ${list.total === 1 ? "match" : "matches"}` : ""}
            </p>

            <ul key={listKey} className={cn("-mx-1 flex flex-1 flex-col gap-0.5 px-1 transition-opacity lg:overflow-y-auto", loading && list && "opacity-55")}>
              {list === null ? (
                Array.from({ length: 8 }, (_, i) => (
                  <li key={i} className="flex items-center gap-3 px-3 py-2.5">
                    <Skeleton className="size-10" />
                    <span className="grid flex-1 gap-1.5">
                      <Skeleton className="h-3.5 w-3/5" />
                      <Skeleton className="h-3 w-1/4" />
                    </span>
                  </li>
                ))
              ) : list.rows.length === 0 ? (
                <li className="flex flex-col items-center gap-2 px-4 py-10 text-center">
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
                          choose({ q: "", status: "all" });
                        }}
                      >
                        Show everyone
                      </Button>
                    </>
                  )}
                </li>
              ) : (
                list.rows.map((r, i) => (
                  <li key={r.id} className={cn(stagger && i < STAGGERED && "animate-row-in")} style={{ "--i": i } as CSSProperties}>
                    <Link
                      href={`${base}/${r.id}`}
                      aria-current={r.id === selectedId ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-3 rounded-[14px] px-3 py-2.5 transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                        r.id === selectedId ? "bg-muted" : "hover:bg-muted/60"
                      )}
                    >
                      <MemberAvatar name={r.name} gymSlug={gymSlug} photoFileId={r.photoFileId} shape="square" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">{r.name}</span>
                        <span className="block text-[12.5px] text-muted-foreground">{r.number}</span>
                      </span>
                      <StatusDot tone={r.tone}>{r.status}</StatusDot>
                    </Link>
                  </li>
                ))
              )}
              {list && left > 0 && (
                <li className="px-1 pt-1 pb-0.5">
                  <Button variant="ghost" className="w-full text-muted-foreground" disabled={loadingMore || loading} onClick={() => void load(filters, list.page + 1)}>
                    {loadingMore && <Loader2 className="animate-spin" aria-hidden />} Show more · {left.toLocaleString("en-IN")} left
                  </Button>
                </li>
              )}
            </ul>
          </section>
        )}

        <div className={cn("min-w-0", mode === "index" && "hidden lg:block")}>
          {(mode === "member" || mode === "new") && (
            <Link href={listHref(base, filters)} className="mb-3 inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground lg:hidden">
              <ArrowLeft className="size-4" aria-hidden /> {title}
            </Link>
          )}
          {children}
        </div>
      </div>
    </div>
  );
}

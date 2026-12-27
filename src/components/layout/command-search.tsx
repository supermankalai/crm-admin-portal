"use client";

import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { ArrowRight, Search, Zap } from "lucide-react";
import { matchCommands, memberHitsFor } from "@/domain/command-search";
import { searchMembersAction } from "@/app/g/[gymSlug]/command-actions";
import { cn, initials } from "@/lib/utils";

export type CommandLink = { label: string; href: string; keywords?: string[] };

type MemberHit = { id: string; name: string; number: string; status: "active" | "frozen" | "expired" | "none"; planName: string | null };

type Option = { id: string; href: string; group: "Members" | "Actions" | "Go to"; render: ReactNode };

/** Consecutive options of the same group, keeping each option's index for the keyboard cursor. */
function groupOptions(options: Option[]) {
  const groups: { name: Option["group"]; items: { o: Option; i: number }[] }[] = [];
  options.forEach((o, i) => {
    const last = groups.at(-1);
    if (last && last.name === o.group) last.items.push({ o, i });
    else groups.push({ name: o.group, items: [{ o, i }] });
  });
  return groups;
}

const STATUS: Record<MemberHit["status"], { label: string; dot: string }> = {
  active: { label: "Active", dot: "bg-good" },
  frozen: { label: "Frozen", dot: "bg-ring" },
  expired: { label: "Expired", dot: "bg-bad" },
  none: { label: "No membership", dot: "bg-muted-foreground" },
};

/**
 * Ctrl/⌘+K search: members (server search, debounced), quick actions and pages, all limited to
 * what the signed-in user may open. Combobox + listbox pattern for screen readers.
 */
export function CommandSearch({
  open,
  onOpenChange,
  slug,
  base,
  pages,
  actions,
  canSearchMembers,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  slug: string;
  base: string;
  pages: CommandLink[];
  actions: CommandLink[];
  canSearchMembers: boolean;
}) {
  const router = useRouter();
  const listId = useId();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ q: string; rows: MemberHit[] } | null>(null);
  const [active, setActive] = useState(0);
  const latest = useRef(0);

  // Debounced member search; stale responses are dropped.
  useEffect(() => {
    const q = query.trim();
    if (!canSearchMembers || q.length < 2) return;
    const ticket = ++latest.current;
    const timer = setTimeout(async () => {
      const res = await searchMembersAction(slug, { q });
      if (ticket === latest.current) setFound({ q, rows: res.ok ? (res.data as MemberHit[]) : [] });
    }, 200);
    return () => clearTimeout(timer);
  }, [query, slug, canSearchMembers]);

  const options = useMemo<Option[]>(() => {
    const out: Option[] = [];
    const shownMembers = memberHitsFor(found, query);
    for (const m of shownMembers) {
      const s = STATUS[m.status];
      out.push({
        id: `m-${m.id}`,
        href: `${base}/members/${m.id}`,
        group: "Members",
        render: (
          <>
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-xs font-semibold text-foreground">{initials(m.name)}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{m.name}</span>
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className={cn("size-1.5 rounded-full", s.dot)} aria-hidden />
                {s.label}
                {m.planName ? `, ${m.planName}` : ""}
                <span className="ml-1 tabular-nums">{m.number}</span>
              </span>
            </span>
          </>
        ),
      });
    }
    for (const a of matchCommands(actions, query)) {
      out.push({
        id: `a-${a.href}`,
        href: a.href,
        group: "Actions",
        render: (
          <>
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-foreground" aria-hidden>
              <Zap className="size-4" />
            </span>
            <span className="flex-1 font-medium">{a.label}</span>
          </>
        ),
      });
    }
    for (const p of matchCommands(pages, query)) {
      out.push({
        id: `p-${p.href}`,
        href: p.href,
        group: "Go to",
        render: (
          <>
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-foreground" aria-hidden>
              <ArrowRight className="size-4" />
            </span>
            <span className="flex-1 font-medium">{p.label}</span>
          </>
        ),
      });
    }
    return out;
  }, [found, actions, pages, query, base]);

  const current = Math.min(active, Math.max(0, options.length - 1));

  const close = (next: boolean) => {
    onOpenChange(next);
    if (!next) {
      setQuery("");
      setFound(null);
      setActive(0);
    }
  };

  const go = (href: string) => {
    close(false);
    router.push(href);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!options.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((current + 1) % options.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((current - 1 + options.length) % options.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      go(options[current].href);
    }
  };

  // Keep the highlighted option in view while moving with the keyboard.
  useEffect(() => {
    document.getElementById(`${listId}-${current}`)?.scrollIntoView({ block: "nearest" });
  }, [current, listId]);


  return (
    <DialogPrimitive.Root open={open} onOpenChange={close}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[#101828]/30 backdrop-blur-[3px] data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed top-[10vh] left-1/2 z-50 w-[calc(100%-1.5rem)] max-w-[640px] -translate-x-1/2 overflow-hidden rounded-[26px] border bg-popover text-popover-foreground shadow-float duration-200 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-[0.98] data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-[0.98]"
        >
          <DialogPrimitive.Title className="sr-only">Search and quick actions</DialogPrimitive.Title>
          <div className="flex items-center gap-3 border-b px-5 py-4 text-muted-foreground">
            <Search className="size-5 shrink-0" aria-hidden />
            <input
              autoFocus
              role="combobox"
              aria-expanded
              aria-controls={listId}
              aria-activedescendant={options.length ? `${listId}-${current}` : undefined}
              aria-autocomplete="list"
              aria-label={canSearchMembers ? "Search members, or type what to do" : "Type what to do"}
              placeholder={canSearchMembers ? "Search members, or type what to do" : "Type what to do"}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
              className="min-w-0 flex-1 bg-transparent text-lg tracking-tight text-foreground outline-none placeholder:text-muted-foreground"
            />
            <kbd className="rounded-lg bg-muted px-2 py-1 text-xs font-medium text-muted-foreground">Esc</kbd>
          </div>

          <div id={listId} role="listbox" aria-label="Results" className="max-h-[min(60vh,460px)] overflow-y-auto p-2">
            {options.length === 0 && (
              <p className="px-3 py-8 text-center text-sm text-muted-foreground">
                Nothing matches &ldquo;{query.trim()}&rdquo;. Try a name, a member number or a page.
              </p>
            )}
            {groupOptions(options).map((g, gi) => (
              <div key={g.name} role="group" aria-labelledby={`${listId}-g${gi}`}>
                <p id={`${listId}-g${gi}`} aria-hidden className="type-label px-3 pt-3 pb-1.5 text-muted-foreground">
                  {g.name}
                </p>
                {g.items.map(({ o, i }) => (
                  <div
                    key={o.id}
                    id={`${listId}-${i}`}
                    role="option"
                    aria-selected={i === current}
                    onMouseMove={() => setActive(i)}
                    onClick={() => go(o.href)}
                    className={cn("flex cursor-pointer items-center gap-3 rounded-2xl px-3 py-2.5 text-sm", i === current && "bg-accent")}
                  >
                    {o.render}
                  </div>
                ))}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap justify-between gap-2 border-t px-5 py-3 text-xs text-muted-foreground">
            <span>
              <kbd className="rounded-md bg-muted px-1.5 py-0.5">↑</kbd> <kbd className="rounded-md bg-muted px-1.5 py-0.5">↓</kbd> to move,{" "}
              <kbd className="rounded-md bg-muted px-1.5 py-0.5">Enter</kbd> to open
            </span>
            <span className="hidden sm:inline">Open this anywhere with Ctrl K or /</span>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

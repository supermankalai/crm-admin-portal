"use client";

import { gymUrl } from "@/lib/gym-url";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bell,
  Building2,
  CalendarClock,
  CalendarDays,
  ChartColumn,
  Check,
  ChevronDown,
  Clapperboard,
  ClipboardList,
  CreditCard,
  Dumbbell,
  FileText,
  House,
  ImageIcon,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Megaphone,
  MessageCircle,
  Moon,
  Plus,
  Receipt,
  ScrollText,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Sun,
  Tag,
  TrendingUp,
  UserCog,
  UserPlus,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { buildHubs, tabScrollLeft, tabStrips, type HubKey } from "@/domain/hubs";
import type { NavIcon } from "@/components/layout/nav-config";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { CommandSearch, type CommandLink } from "@/components/layout/command-search";
import { useSlidingPill } from "@/components/motion/use-sliding-pill";
import { PoweredBy } from "@/components/layout/powered-by";
import { SideMenu, SideMenuGroup, SideMenuMark, sideMenuItemClass } from "@/components/layout/side-menu";
import { useThemeToggle } from "@/components/layout/theme-toggle";
import { cn, initials } from "@/lib/utils";

const HUB_ICONS: Record<HubKey, typeof House> = {
  desk: House,
  members: Users,
  money: Wallet,
  classes: CalendarDays,
  grow: TrendingUp,
  setup: SlidersHorizontal,
};

/** The icon on each page's tab. Pages in one hub never share an icon. */
const TAB_ICONS: Record<NavIcon, LucideIcon> = {
  dashboard: LayoutDashboard,
  members: Users,
  payments: CreditCard,
  plans: Tag,
  reports: ChartColumn,
  classes: CalendarDays,
  schedule: CalendarClock,
  pt: Dumbbell,
  workouts: ClipboardList,
  leads: UserPlus,
  forms: FileText,
  ads: Megaphone,
  whatsapp: MessageCircle,
  announcements: Bell,
  banners: ImageIcon,
  shop: ShoppingBag,
  studio: Clapperboard,
  staff: UserCog,
  settings: Settings,
  billing: Receipt,
  audit: ScrollText,
  notifications: Bell,
};

export type ShellProps = {
  gym: { slug: string; name: string; brandColor: string; logoUrl?: string | null };
  /** Prefix for this gym's links ("" on its own subdomain). */
  base: string;
  /** Bell in the header; omitted when the user can't see notifications. */
  notifications?: { href: string; unread: number };
  roleLabel: string;
  user: { name: string; email: string; isSuperAdmin: boolean };
  nav: { label: string; href: string; hub: HubKey | null; keywords?: string[]; group?: string; icon?: NavIcon }[];
  /** Quick actions for the command search, already filtered by permission. */
  actions: CommandLink[];
  /** "Add member" in the top bar, when the user may add members. */
  addMemberHref?: string;
  /** More buttons in the top bar, before Add member (Add enquiry). */
  headerActions?: ReactNode;
  canSearchMembers: boolean;
  gyms: { slug: string; name: string; roleLabel: string; brandColor: string }[];
  banner?: ReactNode;
  logoutAction: () => Promise<void>;
  children: ReactNode;
};

function GymMark({ name, color, logoUrl, className }: { name: string; color: string; logoUrl?: string | null; className?: string }) {
  if (logoUrl) {
    // eslint-disable-next-line @next/next/no-img-element -- served by our authenticated file route
    return <img src={logoUrl} alt="" className={cn("size-9 shrink-0 rounded-xl border bg-card object-contain", className)} />;
  }
  return (
    <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl text-xs font-bold text-white", className)} style={{ backgroundColor: color }} aria-hidden>
      {initials(name) || <Building2 className="size-4" />}
    </span>
  );
}

function GymSwitcher({ gym, gyms }: Pick<ShellProps, "gym" | "gyms">) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          className="flex min-w-0 items-center gap-2.5 rounded-2xl p-1 pr-2 text-left transition-colors hover:bg-black/5 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:hover:bg-white/5"
          aria-label={`Current gym: ${gym.name}. Switch gym`}
        >
          <GymMark name={gym.name} color={gym.brandColor} logoUrl={gym.logoUrl} />
          <span className="hidden max-w-[200px] truncate text-[15px] font-semibold tracking-tight sm:block">{gym.name}</span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel className="type-label text-muted-foreground">Switch gym</DropdownMenuLabel>
        {gyms.map((g) => (
          <DropdownMenuItem key={g.slug} asChild>
            <Link href={gymUrl(g.slug, "/dashboard", "")} className="flex items-center gap-2">
              <GymMark name={g.name} color={g.brandColor} className="size-7 rounded-lg text-[10px]" />
              <span className="min-w-0 flex-1">
                <span className="block truncate">{g.name}</span>
                <span className="block text-xs text-muted-foreground">{g.roleLabel}</span>
              </span>
              {g.slug === gym.slug && <Check className="size-4" aria-label="Current gym" />}
            </Link>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/signup">
            <Plus /> Request another gym
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function AccountMenu({ user, roleLabel, logoutAction }: Pick<ShellProps, "user" | "roleLabel" | "logoutAction">) {
  const { dark, toggle } = useThemeToggle();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          className="grid size-10 shrink-0 place-items-center rounded-full bg-primary text-[13px] font-semibold text-primary-foreground transition-transform hover:scale-[1.04] focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
          aria-label="Account menu"
        >
          {initials(user.name)}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>
          <div className="font-semibold">{user.name}</div>
          <div className="truncate text-xs font-normal text-muted-foreground">{user.email}</div>
          <div className="mt-1 text-xs font-normal text-muted-foreground">Signed in as {roleLabel}</div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/select-gym">
            <Building2 /> All my gyms
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/account">
            <KeyRound /> Account &amp; security
          </Link>
        </DropdownMenuItem>
        {user.isSuperAdmin && (
          <DropdownMenuItem asChild>
            <Link href="/admin">
              <ShieldCheck /> Platform admin
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={toggle}>
          {dark ? <Sun /> : <Moon />} {dark ? "Light mode" : "Dark mode"}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => void logoutAction()}>
          <LogOut /> Log out
        </DropdownMenuItem>
        <PoweredBy className="px-2.5 pt-2 pb-1" />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Floating glass dock: one button per hub, with an ink pill that slides to the current hub. */
function Dock({ hubs }: { hubs: ReturnType<typeof buildHubs>["hubs"] }) {
  const activeKey = hubs.find((h) => h.active)?.key ?? null;
  const { register, pill } = useSlidingPill(activeKey);

  if (hubs.length < 2) return null;
  return (
    <nav
      aria-label="Main menu"
      className="fixed bottom-3 left-1/2 z-40 flex max-w-[calc(100%-1rem)] -translate-x-1/2 overflow-x-auto rounded-[22px] border border-white/70 bg-white/80 p-1.5 shadow-float backdrop-blur-xl backdrop-saturate-150 sm:bottom-6 print:hidden dark:border-white/10 dark:bg-[#1b2029]/80"
    >
      <div className="relative flex gap-0.5">
        {pill && (
          <span
            aria-hidden
            className="absolute inset-y-0 left-0 rounded-2xl bg-primary transition-[transform,width] duration-300 ease-[cubic-bezier(.2,.7,.2,1)]"
            style={{ width: pill.w, transform: `translateX(${pill.x}px)` }}
          />
        )}
        {hubs.map((h) => {
          const Icon = HUB_ICONS[h.key];
          return (
            <Link
              key={h.key}
              ref={register(h.key)}
              href={h.href}
              aria-current={h.active ? "page" : undefined}
              className={cn(
                "relative flex min-w-[64px] flex-col items-center gap-1 rounded-2xl px-2.5 pt-2.5 pb-2 text-[11.5px] font-semibold transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none sm:min-w-[72px]",
                h.active ? "text-primary-foreground" : "text-muted-foreground hover:bg-black/5 hover:text-foreground dark:hover:bg-white/5",
                h.active && !pill && "bg-primary"
              )}
            >
              <Icon className="size-[18px]" strokeWidth={1.75} aria-hidden />
              {h.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

/**
 * Pages inside the current hub, shown above the page when the hub has more than one. Each group of
 * tabs (Grow) gets its own strip; screen readers hear the group's name. The ink pill slides to the
 * open tab, also across strips. When the row doesn't fit (phones) it scrolls sideways, and the open
 * tab is scrolled into view.
 */
function HubTabs({ hub }: { hub: ReturnType<typeof buildHubs>["hubs"][number] }) {
  const activeHref = hub.items.find((i) => i.active)?.href ?? null;
  const { register, pill } = useSlidingPill(activeHref);
  const rowRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const show = () => {
      const row = rowRef.current;
      const tab = row?.querySelector<HTMLElement>('[aria-current="page"]');
      if (!row || !tab) return;
      row.scrollLeft = tabScrollLeft({ scrollLeft: row.scrollLeft, width: row.clientWidth }, { left: tab.offsetLeft, width: tab.offsetWidth });
    };
    show();
    // Tabs widen once the web font loads; check again then.
    let cancelled = false;
    void document.fonts?.ready.then(() => {
      if (!cancelled) show();
    });
    return () => {
      cancelled = true;
    };
  }, [activeHref]);

  return (
    <nav ref={rowRef} aria-label={`${hub.label} pages`} className="mb-6.5 w-fit max-w-full overflow-x-auto pb-0.5 xl:hidden print:hidden">
      {/* One positioned box around every strip, so the pill can slide from one strip to the next. */}
      <div className="relative flex w-max gap-3">
        {pill && (
          <span
            aria-hidden
            className="absolute left-0 rounded-xl bg-primary transition-[transform,width] duration-300 ease-[cubic-bezier(.2,.7,.2,1)]"
            style={{ top: pill.y, height: pill.h, width: pill.w, transform: `translateX(${pill.x}px)` }}
          />
        )}
        {tabStrips(hub.items).map((strip) => (
          <div key={strip.items[0].href} role={strip.group ? "group" : undefined} aria-label={strip.group} className="flex gap-1 rounded-2xl border bg-card p-1 shadow-xs">
            {strip.items.map((i) => {
              const Icon = i.icon ? TAB_ICONS[i.icon as NavIcon] : undefined;
              return (
                <Link
                  key={i.href}
                  ref={register(i.href)}
                  href={i.href}
                  aria-current={i.active ? "page" : undefined}
                  className={cn(
                    "relative flex h-9 items-center gap-2 rounded-xl pr-3.5 pl-3 text-sm font-medium whitespace-nowrap transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                    i.active ? "text-primary-foreground" : "text-foreground hover:bg-accent",
                    i.active && !pill && "bg-primary"
                  )}
                >
                  {Icon && <Icon className="size-4 shrink-0 opacity-85" strokeWidth={1.75} aria-hidden />}
                  {i.label}
                </Link>
              );
            })}
          </div>
        ))}
      </div>
    </nav>
  );
}

/** The same pages as HubTabs, as a menu on the left on wide screens. Groups (Grow) get a heading each. */
function HubSideMenu({ hub }: { hub: ReturnType<typeof buildHubs>["hubs"][number] }) {
  const item = (i: (typeof hub.items)[number]) => {
    const Icon = i.icon ? TAB_ICONS[i.icon as NavIcon] : undefined;
    return (
      <Link key={i.href} href={i.href} aria-current={i.active ? "page" : undefined} className={sideMenuItemClass(i.active)}>
        {Icon && (
          <SideMenuMark active={i.active}>
            <Icon strokeWidth={1.75} />
          </SideMenuMark>
        )}
        <span className="min-w-0 truncate">{i.label}</span>
      </Link>
    );
  };
  return (
    <SideMenu label={`${hub.label} pages`} heading={hub.items.some((i) => i.group) ? undefined : hub.label}>
      {tabStrips(hub.items).map((strip) =>
        strip.group ? (
          <SideMenuGroup key={strip.items[0].href} label={strip.group}>
            {strip.items.map(item)}
          </SideMenuGroup>
        ) : (
          strip.items.map(item)
        )
      )}
    </SideMenu>
  );
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

export function GymShell({
  gym,
  base,
  notifications,
  roleLabel,
  user,
  nav,
  actions,
  addMemberHref,
  headerActions,
  canSearchMembers,
  gyms,
  banner,
  logoutAction,
  children,
}: ShellProps) {
  const pathname = usePathname();
  const [searchOpen, setSearchOpen] = useState(false);
  const { hubs, current } = buildHubs(nav, pathname, base);
  const currentHub = hubs.find((h) => h.key === current);

  // Ctrl/⌘+K anywhere, or "/" when not typing, opens the command search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setSearchOpen(true);
      } else if (e.key === "/" && !e.metaKey && !e.ctrlKey && !e.altKey && !isTyping(e.target)) {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const searchLabel = canSearchMembers ? "Search members, or type what to do" : "Type what to do";

  return (
    <div className="flex min-h-svh flex-col" style={{ "--brand": gym.brandColor } as CSSProperties}>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded-xl focus:bg-card focus:p-2">
        Skip to content
      </a>

      <header className="sticky top-0 z-30 bg-background/80 backdrop-blur-xl print:hidden">
        <div className="mx-auto flex h-[68px] max-w-[1680px] items-center gap-3 px-4 md:px-10">
          <GymSwitcher gym={gym} gyms={gyms} />
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="mx-auto hidden h-11 max-w-[560px] flex-1 items-center gap-2.5 rounded-full border bg-card pr-2 pl-4 text-left text-sm text-muted-foreground shadow-xs transition-colors hover:border-input focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none sm:flex"
          >
            <Search className="size-[18px] shrink-0" aria-hidden />
            <span className="flex-1 truncate">{searchLabel}</span>
            <kbd className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium">Ctrl K</kbd>
          </button>
          <div className="ml-auto flex items-center gap-2 sm:ml-0">
            <Button variant="outline" size="icon" className="size-10 sm:hidden" onClick={() => setSearchOpen(true)} aria-label={searchLabel}>
              <Search />
            </Button>
            {headerActions}
            {addMemberHref && (
              <Button asChild className="hidden md:inline-flex">
                <Link href={addMemberHref}>
                  <Plus /> Add member
                </Link>
              </Button>
            )}
            {notifications && (
              <Button asChild variant="outline" size="icon" className="relative size-10">
                <Link href={notifications.href} aria-label={notifications.unread ? `Notifications, ${notifications.unread} unread` : "Notifications"}>
                  <Bell aria-hidden />
                  {notifications.unread > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-background bg-brand px-1 text-[10px] leading-none font-semibold text-white tabular-nums" aria-hidden>
                      {notifications.unread > 99 ? "99+" : notifications.unread}
                    </span>
                  )}
                </Link>
              </Button>
            )}
            <AccountMenu user={user} roleLabel={roleLabel} logoutAction={logoutAction} />
          </div>
        </div>
      </header>

      <div className="print:hidden">{banner}</div>

      <main id="main" className="mx-auto w-full max-w-[1680px] flex-1 px-4 pt-4 pb-36 md:px-10 md:pt-6 print:p-0">
        {currentHub && currentHub.items.length > 1 ? (
          <div className="xl:flex xl:items-start xl:gap-8">
            <HubSideMenu hub={currentHub} />
            <div className="min-w-0 flex-1">
              <HubTabs hub={currentHub} />
              {children}
            </div>
          </div>
        ) : (
          children
        )}
      </main>

      <Dock hubs={hubs} />

      <CommandSearch
        open={searchOpen}
        onOpenChange={setSearchOpen}
        slug={gym.slug}
        base={base}
        pages={nav.map(({ label, href, keywords }) => ({ label, href, keywords }))}
        actions={actions}
        canSearchMembers={canSearchMembers}
      />
    </div>
  );
}

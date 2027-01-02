"use client";

import { gymUrl } from "@/lib/gym-url";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bell,
  Building2,
  CalendarClock,
  CalendarDays,
  Banknote,
  ChartColumn,
  Footprints,
  Gauge,
  UserMinus,
  Check,
  ChevronDown,
  ChevronRight,
  Clapperboard,
  ClipboardList,
  Salad,
  CreditCard,
  HandCoins,
  Dumbbell,
  FileText,
  House,
  ImageIcon,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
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
  UserCheck,
  UserCog,
  UserPlus,
  Users,
  Wallet,
  X,
  ReceiptIndianRupee,
  CalendarCheck,
  PiggyBank,
  Tags,
  type LucideIcon,
} from "lucide-react";
import { buildHubs, tabStrips, withCurrentOpen, type HubKey } from "@/domain/hubs";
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
import { PoweredBy } from "@/components/layout/powered-by";
import { useThemeToggle } from "@/components/layout/theme-toggle";
import { cn, initials } from "@/lib/utils";

const HUB_ICONS: Record<HubKey, typeof House> = {
  desk: House,
  members: Users,
  money: Wallet,
  classes: CalendarDays,
  grow: TrendingUp,
  setup: SlidersHorizontal,
  analytics: ChartColumn,
};

/** The icon on each page's tab. Pages in one hub never share an icon. */
const TAB_ICONS: Record<NavIcon, LucideIcon> = {
  dashboard: LayoutDashboard,
  members: Users,
  payments: CreditCard,
  dues: HandCoins,
  plans: Tag,
  reports: ChartColumn,
  insights: Gauge,
  leaving: UserMinus,
  visits: Footprints,
  revenue: Banknote,
  classes: CalendarDays,
  schedule: CalendarClock,
  pt: Dumbbell,
  ptClients: UserCheck,
  workouts: ClipboardList,
  diet: Salad,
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
  expenses: ReceiptIndianRupee,
  bills: CalendarCheck,
  profit: PiggyBank,
  expenseSetup: Tags,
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

function GymSwitcher({ gym, gyms, wide = false }: Pick<ShellProps, "gym" | "gyms"> & { wide?: boolean }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          className={cn(
            "flex min-w-0 items-center gap-2.5 rounded-2xl p-1 pr-2 text-left transition-colors hover:bg-black/5 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:hover:bg-white/5",
            wide && "w-full"
          )}
          aria-label={`Current gym: ${gym.name}. Switch gym`}
        >
          <GymMark name={gym.name} color={gym.brandColor} logoUrl={gym.logoUrl} />
          <span className={cn("max-w-[200px] truncate text-[15px] font-semibold tracking-tight", wide ? "flex-1" : "hidden sm:block")}>{gym.name}</span>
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

type SidebarHub = ReturnType<typeof buildHubs>["hubs"][number];

const sidebarItem = (active: boolean) =>
  cn(
    "group/item flex min-h-10 w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm transition-[background-color,color,box-shadow] duration-150 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
    active ? "bg-brand/10 font-semibold text-foreground shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--brand)_18%,transparent)]" : "text-muted-foreground hover:bg-accent hover:text-foreground"
  );

/** One page under a section, with its own icon. */
function SidebarPage({ item, onNavigate }: { item: SidebarHub["items"][number]; onNavigate?: () => void }) {
  const Icon = item.icon ? TAB_ICONS[item.icon as NavIcon] : undefined;
  return (
    <li>
      <Link href={item.href} aria-current={item.active ? "page" : undefined} onClick={onNavigate} className={cn(sidebarItem(item.active), "min-h-9 gap-2.5 py-1.5 pl-3")}>
        {Icon && <Icon className={cn("size-4 shrink-0 transition-colors", item.active ? "text-brand" : "opacity-75 group-hover/item:opacity-100")} strokeWidth={1.75} aria-hidden />}
        <span className="min-w-0 truncate">{item.label}</span>
      </Link>
    </li>
  );
}

/**
 * The main menu: one entry per section. A section with one page (Desk, Members) is a link to it;
 * the others open to list their pages underneath, Grow's in its groups. The current section opens.
 */
function SidebarNav({ hubs, current, onNavigate }: { hubs: SidebarHub[]; current: HubKey | null; onNavigate?: () => void }) {
  const [open, setOpen] = useState<HubKey[]>(() => (current ? [current] : []));
  const [seen, setSeen] = useState(current);
  if (seen !== current) {
    setSeen(current);
    setOpen((o) => withCurrentOpen(o, current));
  }

  return (
    <nav aria-label="Main menu" className="flex-1 overflow-y-auto px-3 py-2">
      <ul className="flex flex-col gap-0.5">
        {hubs.map((h) => {
          const HubIcon = HUB_ICONS[h.key];
          if (h.items.length === 1) {
            const only = h.items[0];
            return (
              <li key={h.key}>
                <Link href={only.href} aria-current={only.active ? "page" : undefined} onClick={onNavigate} className={sidebarItem(only.active)}>
                  <HubIcon className={cn("size-[18px] shrink-0", only.active && "text-brand")} strokeWidth={1.75} aria-hidden />
                  <span className="min-w-0 truncate">{only.label}</span>
                </Link>
              </li>
            );
          }
          const isOpen = open.includes(h.key);
          const listId = `sidebar-${h.key}`;
          return (
            <li key={h.key}>
              <button
                type="button"
                aria-expanded={isOpen}
                aria-controls={listId}
                onClick={() => setOpen((o) => (o.includes(h.key) ? o.filter((k) => k !== h.key) : [...o, h.key]))}
                className={cn(sidebarItem(false), h.active && "font-semibold text-foreground")}
              >
                <HubIcon className={cn("size-[18px] shrink-0", h.active && "text-brand")} strokeWidth={1.75} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{h.label}</span>
                <ChevronRight className={cn("size-4 shrink-0 transition-transform duration-200", isOpen && "rotate-90")} aria-hidden />
              </button>
              {/* Always rendered so it can slide open; inert while closed, so Tab skips its links. */}
              <div
                id={listId}
                inert={!isOpen}
                className={cn(
                  "grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(.2,.7,.2,1)] motion-reduce:transition-none",
                  isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                )}
              >
                <div className="min-h-0 overflow-hidden">
                <div className="mt-0.5 mb-1.5 ml-[21px] border-l pl-2.5">
                  {tabStrips(h.items).map((strip) =>
                    strip.group ? (
                      <div key={strip.items[0].href} role="group" aria-labelledby={`${listId}-${strip.items[0].href}`} className="mt-1.5 first:mt-0">
                        <p id={`${listId}-${strip.items[0].href}`} className="px-3 pt-1 pb-1 text-[11.5px] font-medium text-muted-foreground/80">
                          {strip.group}
                        </p>
                        <ul className="flex flex-col gap-0.5">
                          {strip.items.map((i) => (
                            <SidebarPage key={i.href} item={i} onNavigate={onNavigate} />
                          ))}
                        </ul>
                      </div>
                    ) : (
                      <ul key={strip.items[0].href} className="flex flex-col gap-0.5">
                        {strip.items.map((i) => (
                          <SidebarPage key={i.href} item={i} onNavigate={onNavigate} />
                        ))}
                      </ul>
                    )
                  )}
                </div>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** The sidebar's contents: the gym at the top, the menu, and the GymPilot line at the bottom. */
function SidebarBody({ gym, gyms, hubs, current, onNavigate }: Pick<ShellProps, "gym" | "gyms"> & { hubs: SidebarHub[]; current: HubKey | null; onNavigate?: () => void }) {
  return (
    <>
      <div className="flex h-[68px] shrink-0 items-center border-b px-3">
        <GymSwitcher gym={gym} gyms={gyms} wide />
      </div>
      <SidebarNav hubs={hubs} current={current} onNavigate={onNavigate} />
      <PoweredBy className="shrink-0 border-t px-5 py-3" />
    </>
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
  const [menuOpen, setMenuOpen] = useState(false);
  const { hubs, current } = buildHubs(nav, pathname, base);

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
    <div className="min-h-svh lg:pl-[260px] print:pl-0" style={{ "--brand": gym.brandColor } as CSSProperties}>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded-xl focus:bg-card focus:p-2">
        Skip to content
      </a>

      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[260px] flex-col border-r bg-card shadow-[1px_0_0_rgb(16_24_40/2%),8px_0_24px_-20px_rgb(16_24_40/18%)] lg:flex print:hidden">
        <SidebarBody gym={gym} gyms={gyms} hubs={hubs} current={current} />
      </aside>

      {/* Phones and tablets: the same menu slides in from the left. */}
      <DialogPrimitive.Root open={menuOpen} onOpenChange={setMenuOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[#101828]/35 backdrop-blur-[2px] data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 lg:hidden" />
          <DialogPrimitive.Content className="fixed inset-y-0 left-0 z-50 flex w-[280px] max-w-[85vw] flex-col bg-card shadow-float data-[state=closed]:animate-out data-[state=closed]:slide-out-to-left data-[state=open]:animate-in data-[state=open]:slide-in-from-left lg:hidden">
            <DialogPrimitive.Title className="sr-only">Menu</DialogPrimitive.Title>
            <SidebarBody gym={gym} gyms={gyms} hubs={hubs} current={current} onNavigate={() => setMenuOpen(false)} />
            <DialogPrimitive.Close className="absolute top-4 right-3 grid size-9 place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none" aria-label="Close menu">
              <X className="size-4" aria-hidden />
            </DialogPrimitive.Close>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <header className="sticky top-0 z-30 border-b bg-background/85 backdrop-blur-xl print:hidden">
        <div className="mx-auto flex h-[68px] max-w-[1600px] items-center gap-3 px-4 md:px-8">
          <Button variant="outline" size="icon" className="size-10 lg:hidden" onClick={() => setMenuOpen(true)} aria-label="Open menu">
            <Menu aria-hidden />
          </Button>
          <div className="min-w-0 lg:hidden">
            <GymSwitcher gym={gym} gyms={gyms} />
          </div>
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="hidden h-11 max-w-[560px] flex-1 items-center gap-2.5 rounded-full border bg-card pr-2 pl-4 text-left text-sm text-muted-foreground shadow-xs transition-colors hover:border-input focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none sm:flex"
          >
            <Search className="size-[18px] shrink-0" aria-hidden />
            <span className="flex-1 truncate">{searchLabel}</span>
            <kbd className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium">Ctrl K</kbd>
          </button>
          <div className="ml-auto flex items-center gap-2">
            <Button variant="outline" size="icon" className="size-10 sm:hidden" onClick={() => setSearchOpen(true)} aria-label={searchLabel}>
              <Search />
            </Button>
            {headerActions}
            {/* The members table has its own Add member beside Import and Export. */}
            {addMemberHref && pathname !== `${base}/members` && (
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

      <main id="main" className="mx-auto w-full max-w-[1600px] px-4 pt-5 pb-16 md:px-8 md:pt-6 print:p-0">
        {children}
      </main>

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

import Link from "next/link";
import { BrandMark } from "@/components/layout/brand-mark";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type PublicPageKey = "about" | "help" | "demo" | "signin";

const LINKS = [
  { key: "about", href: "/about", label: "About GymPilot", short: "About" },
  { key: "help", href: "/help", label: "Help", short: "Help" },
] as const;

const link =
  "rounded-[10px] px-2.5 py-1.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:font-medium aria-[current=page]:text-foreground";

/**
 * The bar for people who aren't signed in: About, Help and Book a demo. On the public pages it
 * carries the GymPilot mark and a Sign in link too. Above the sign-in card it shows the mark only on
 * small screens (large screens have it on the dark panel).
 */
export function PublicNav({ current, brand = "always", className }: { current: PublicPageKey; brand?: "always" | "small-screens"; className?: string }) {
  const signIn = current !== "signin";
  return (
    <nav aria-label="GymPilot" className={cn("flex w-full flex-wrap items-center gap-x-1 gap-y-2", className)}>
      <Link
        href="/about"
        className={cn("mr-auto flex items-center gap-2 rounded-[10px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", brand === "small-screens" && "lg:hidden")}
      >
        <BrandMark /> GymPilot
      </Link>
      <div className="ml-auto flex flex-wrap items-center gap-1">
        {LINKS.map((l) => (
          <Link key={l.key} href={l.href} aria-current={current === l.key ? "page" : undefined} className={link}>
            <span className="sm:hidden">{l.short}</span>
            <span className="hidden sm:inline">{l.label}</span>
          </Link>
        ))}
        {signIn && (
          <Link href="/login" className={link}>
            Sign in
          </Link>
        )}
        <Link href="/demo" aria-current={current === "demo" ? "page" : undefined} className={cn(buttonVariants({ size: "sm" }), "ml-1")}>
          Book a demo
        </Link>
      </div>
    </nav>
  );
}

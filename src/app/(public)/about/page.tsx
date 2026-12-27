import type { Metadata } from "next";
import Link from "next/link";
import { CalendarCheck, Fingerprint, IndianRupee, Megaphone, ShieldCheck, Smartphone, type LucideIcon } from "lucide-react";
import { LEGAL } from "@/app/(legal)/legal-info";
import { GymScene } from "@/components/auth/gym-scene";
import { PublicPage } from "@/components/public/public-page";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "About GymPilot",
  description: "Gym management software for owners, front desks and trainers: members, payments, check-ins, classes, training and a members' app.",
};

/** What GymPilot does, grouped the way a gym owner thinks about their day. Features only; never member data. */
const GROUPS: { icon: LucideIcon; title: string; items: string[] }[] = [
  {
    icon: Fingerprint,
    title: "At the front desk",
    items: ["Fingerprint and face check-in with eSSL devices", "Today's desk: who came in, whose plan ends soon, who to call", "Member profiles with photos, notes and documents"],
  },
  {
    icon: IndianRupee,
    title: "Memberships and money",
    items: ["Membership plans and renewals", "Invoices, receipts and dues, paid by cash, card or transfer", "Online payments through your own Razorpay account", "Reports on revenue, plans and attendance"],
  },
  {
    icon: CalendarCheck,
    title: "Classes and training",
    items: ["A class timetable with bookings and waitlists", "Personal training packages and sessions", "Workout plans for every client", "Live online classes and training calls"],
  },
  {
    icon: Smartphone,
    title: "An app for your members",
    items: ["Their membership card and class bookings", "Workouts from their trainer", "Paying for plans online, where your gym turns it on", "News and offers from your gym"],
  },
  {
    icon: Megaphone,
    title: "Growing your gym",
    items: ["A lead board to follow up every enquiry", "Join forms with a QR code for posters", "Announcements and banners in the members' app", "A shop for supplements and gear"],
  },
  {
    icon: ShieldCheck,
    title: "For owners",
    items: ["Several branches under one account", "Staff roles, so each person sees only what they need", "A log of every change, and who made it", "Your own web address, like yourgym.aatralx.com"],
  },
];

const heroPrimary = "bg-hero-foreground text-hero hover:bg-hero-foreground/90";
const heroSecondary = "border border-white/20 bg-transparent text-hero-foreground shadow-none hover:bg-white/10 hover:text-hero-foreground";

export default function AboutPage() {
  return (
    <PublicPage current="about">
      <section className="relative isolate overflow-hidden rounded-[26px] bg-hero px-6 py-10 text-hero-foreground sm:px-10 sm:py-14">
        <div aria-hidden className="pointer-events-none absolute -top-32 -right-24 -z-10 size-[28rem] rounded-full opacity-25 blur-3xl" style={{ background: "var(--brand)" }} />
        <GymScene className="absolute right-0 bottom-0 -z-10 hidden h-full w-[55%] opacity-90 lg:block" />
        <div className="max-w-xl animate-rise-in">
          <h1 className="type-title text-[2rem] leading-tight sm:text-[2.75rem]">Everything your gym runs on, in one place.</h1>
          <p className="mt-4 text-hero-muted sm:text-lg">
            GymPilot is gym software for owners, front desks and trainers. Members, payments, check-ins, classes and training on the web, and an app for your members.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href="/demo" className={cn(buttonVariants({ size: "lg" }), heroPrimary)}>
              Book a demo
            </Link>
            <Link href="/signup" className={cn(buttonVariants({ size: "lg", variant: "outline" }), heroSecondary)}>
              Request a free trial
            </Link>
          </div>
        </div>
      </section>

      <section aria-labelledby="what" className="mt-14">
        <h2 id="what" className="type-section text-[1.5rem]">What it does</h2>
        <div className="mt-6 grid gap-x-10 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
          {GROUPS.map((g) => (
            <div key={g.title} className="border-t pt-5">
              <h3 className="flex items-center gap-2.5 font-semibold">
                <span className="grid size-8 place-items-center rounded-[10px] bg-primary/[0.07]">
                  <g.icon className="size-4" style={{ color: "var(--brand)" }} aria-hidden />
                </span>
                {g.title}
              </h3>
              <ul className="mt-3 grid gap-1.5 text-sm text-muted-foreground">
                {g.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-14 grid gap-10 lg:grid-cols-2">
        <div>
          <h2 className="type-section text-[1.5rem]">Who it&apos;s for</h2>
          <p className="mt-3 leading-relaxed text-muted-foreground">
            Gyms and fitness studios of any size, chains with several branches, and trainers who run their own clients. Each gym&apos;s data is kept strictly separate, and every member of staff
            sees only what their role allows.
          </p>
        </div>
        <div>
          <h2 className="type-section text-[1.5rem]">Who makes it</h2>
          <p className="mt-3 leading-relaxed text-muted-foreground">
            GymPilot is made by {LEGAL.companyName} in Thanjavur, Tamil Nadu (<span className="whitespace-nowrap">{LEGAL.registration}</span>). Questions? Write to{" "}
            <a href={`mailto:${LEGAL.helpEmail}`} className="font-medium text-foreground underline underline-offset-4">
              {LEGAL.helpEmail}
            </a>
            .
          </p>
        </div>
      </section>

      <section className="mt-14 flex flex-col items-start justify-between gap-5 rounded-[22px] border bg-card p-6 shadow-card sm:flex-row sm:items-center sm:p-8">
        <div>
          <h2 className="type-section text-[1.375rem]">See it for your gym</h2>
          <p className="mt-1 text-muted-foreground">Book a demo and we&apos;ll walk you through it, or start a 14-day free trial.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link href="/demo" className={buttonVariants({ size: "lg" })}>
            Book a demo
          </Link>
          <Link href="/signup" className={buttonVariants({ size: "lg", variant: "outline" })}>
            Request a free trial
          </Link>
        </div>
      </section>
    </PublicPage>
  );
}

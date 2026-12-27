import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { LEGAL } from "@/app/(legal)/legal-info";
import { PublicPage } from "@/components/public/public-page";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Help",
  description: "Answers to common questions about GymPilot: getting started, signing in, the members' app, attendance devices, payments and your data.",
};

const a = "font-medium text-foreground underline underline-offset-4";
const mail = (
  <a href={`mailto:${LEGAL.helpEmail}`} className={a}>
    {LEGAL.helpEmail}
  </a>
);

/** Common questions. Every answer must match what the app does today. */
const SECTIONS: { title: string; items: { q: string; a: ReactNode }[] }[] = [
  {
    title: "Getting started",
    items: [
      {
        q: "How do I start using GymPilot?",
        a: (
          <>
            <Link href="/signup" className={a}>Request a free trial</Link>. We review every request, usually within one working day, and email you a link to set up your gym. The trial lasts 14
            days and needs no card.
          </>
        ),
      },
      {
        q: "Can someone show me around first?",
        a: (
          <>
            Yes. <Link href="/demo" className={a}>Book a demo</Link> and we&apos;ll call you to fix a time that suits you.
          </>
        ),
      },
      {
        q: "How much does it cost?",
        a: "Plans are priced per gym per month, by how many members, staff and branches you have. You'll see them all when you request a trial.",
      },
    ],
  },
  {
    title: "Signing in",
    items: [
      {
        q: "Where do I sign in?",
        a: (
          <>
            At <Link href="/login" className={a}>gympilot.aatralx.com</Link>, or at your gym&apos;s own address, like yourgym.aatralx.com. If you work at more than one gym, you choose which one
            after signing in.
          </>
        ),
      },
      {
        q: "I forgot my password.",
        a: <>Write to {mail} from the email address you sign in with, and we&apos;ll help you reset it. Once you&apos;re signed in, you can change your password from your account page.</>,
      },
      {
        q: "My invite link doesn't work.",
        a: "Ask your gym's owner or manager to send you a new invite from the Staff page.",
      },
    ],
  },
  {
    title: "Members and the app",
    items: [
      {
        q: "How do members get the app?",
        a: "Your gym invites each member from their profile, with an email link (it works for 7 days) or a code at the front desk (it works for 30 minutes). After that, members sign in with a one-time code sent to their email.",
      },
      {
        q: "What can members do in the app?",
        a: "See their membership card, book classes, follow the workout plans their trainer sets, and join live sessions. Where the gym turns it on, they can also pay for plans and buy from the gym's shop.",
      },
      {
        q: "A member wants their account deleted.",
        a: (
          <>
            They can ask from the app or from the <Link href="/delete-account" className={a}>Delete your account</Link> page. The gym sees the request and deals with it.
          </>
        ),
      },
    ],
  },
  {
    title: "Attendance devices",
    items: [
      {
        q: "Which devices work with GymPilot?",
        a: "eSSL fingerprint and face devices that can send punches to a cloud server (on some models this is called ADMS).",
      },
      {
        q: "How do I connect a device?",
        a: "Open Settings, then Devices, and follow the steps there: point the device at our server, add it with its serial number, and add each member on the device with their member number. It shows as online within a minute.",
      },
    ],
  },
  {
    title: "Payments",
    items: [
      {
        q: "Can members pay online?",
        a: "Yes, on plans that include online payments. Members pay through your gym's own Razorpay account, so the money goes straight to you. Connect Razorpay in Settings.",
      },
      {
        q: "Can I record payments at the desk?",
        a: "Yes. Record cash, card or transfer payments against a member's invoice; GymPilot keeps the receipt and updates what they owe.",
      },
    ],
  },
  {
    title: "Your data",
    items: [
      {
        q: "Is my gym's data private?",
        a: (
          <>
            Yes. Each gym&apos;s data is kept strictly separate, and your staff see only what their role allows. Read our <Link href="/privacy" className={a}>privacy policy</Link>.
          </>
        ),
      },
      {
        q: "Can I take my data out?",
        a: "Yes. Owners can download members and payments as spreadsheets (CSV) from Reports, on plans that include exports.",
      },
    ],
  },
];

export default function HelpPage() {
  return (
    <PublicPage current="help">
      <div className="grid gap-10 pt-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-14">
        <div>
          <h1 className="type-title sm:text-[2.25rem]">Help</h1>
          <p className="mt-2 text-muted-foreground">Answers to common questions. Can&apos;t find yours? Write to {mail}.</p>

          <div className="mt-8 grid gap-9">
            {SECTIONS.map((s) => (
              <section key={s.title} aria-labelledby={`h-${s.title}`}>
                <h2 id={`h-${s.title}`} className="type-section text-[1.25rem]">
                  {s.title}
                </h2>
                <div className="mt-3 grid gap-2">
                  {s.items.map((item) => (
                    <details key={item.q} className="group rounded-[16px] border bg-card shadow-card open:shadow-none">
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-[16px] px-4 py-3.5 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                        {item.q}
                        <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
                      </summary>
                      <p className="px-4 pb-4 text-sm leading-relaxed text-muted-foreground">{item.a}</p>
                    </details>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>

        <aside className="lg:pt-24">
          <div className="rounded-[22px] bg-hero p-6 text-hero-foreground lg:sticky lg:top-6">
            <h2 className="type-section text-[1.25rem]">Still stuck?</h2>
            <p className="mt-2 text-sm text-hero-muted">Write to us and we&apos;ll get back to you, usually within one working day.</p>
            <a href={`mailto:${LEGAL.helpEmail}`} className="mt-4 block font-semibold underline-offset-4 hover:underline">
              {LEGAL.helpEmail}
            </a>
            <div className="mt-6 border-t border-white/15 pt-5">
              <p className="text-sm text-hero-muted">New to GymPilot?</p>
              <Link href="/demo" className={cn(buttonVariants(), "mt-3 w-full bg-hero-foreground text-hero hover:bg-hero-foreground/90")}>
                Book a demo
              </Link>
            </div>
          </div>
        </aside>
      </div>
    </PublicPage>
  );
}

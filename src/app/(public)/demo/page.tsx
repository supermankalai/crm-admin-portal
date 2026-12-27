import type { Metadata } from "next";
import { Check } from "lucide-react";
import { LEGAL } from "@/app/(legal)/legal-info";
import { PublicPage } from "@/components/public/public-page";
import { Card, CardContent } from "@/components/ui/card";
import { DemoForm } from "./demo-form";

export const metadata: Metadata = {
  title: "Book a demo",
  description: "See GymPilot for your gym. Leave your details and we'll call you to fix a time.",
};

const WHAT_YOU_SEE = [
  "A day at the front desk: check-ins, renewals and who to call",
  "How members pay, book classes and follow their workouts",
  "Setting up your plans, staff and attendance devices",
  "Answers to your questions, for your gym",
];

export default function DemoPage() {
  return (
    <PublicPage current="demo">
      <div className="grid gap-6 pt-2 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-8">
        <section className="relative isolate overflow-hidden rounded-[26px] bg-hero p-7 text-hero-foreground sm:p-9">
          <div aria-hidden className="pointer-events-none absolute -bottom-40 -left-24 -z-10 size-[26rem] rounded-full opacity-25 blur-3xl" style={{ background: "var(--brand)" }} />
          <h1 className="type-title text-[2rem] leading-tight sm:text-[2.5rem]">Book a demo</h1>
          <p className="mt-3 text-hero-muted">Tell us a little about your gym. We&apos;ll call you to fix a time, then walk you through GymPilot.</p>
          <h2 className="mt-8 text-sm font-semibold">What we&apos;ll show you</h2>
          <ul className="mt-3 grid gap-3">
            {WHAT_YOU_SEE.map((item) => (
              <li key={item} className="flex gap-3 text-sm">
                <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full" style={{ background: "var(--brand)" }}>
                  <Check className="size-3 text-white" aria-hidden />
                </span>
                {item}
              </li>
            ))}
          </ul>
          <p className="mt-10 text-sm text-hero-muted">
            Prefer email? Write to{" "}
            <a href={`mailto:${LEGAL.helpEmail}`} className="font-medium text-hero-foreground underline underline-offset-4">
              {LEGAL.helpEmail}
            </a>
            .
          </p>
        </section>

        <Card className="animate-rise-in">
          <CardContent className="py-2">
            <DemoForm />
          </CardContent>
        </Card>
      </div>
    </PublicPage>
  );
}

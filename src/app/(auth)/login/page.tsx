import { BrandMark } from "@/components/layout/brand-mark";
import { LegalLinks } from "@/components/layout/legal-links";
import { PoweredBy } from "@/components/layout/powered-by";
import { FeatureCards } from "@/components/auth/feature-cards";
import { GymScene } from "@/components/auth/gym-scene";
import { PublicNav } from "@/components/public/public-nav";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { safeRedirectPath } from "@/lib/safe-redirect";
import { getSessionUser } from "@/server/auth/session";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

const NOTICES: Record<string, string> = {
  "password-changed": "Your password was changed and you were signed out everywhere. Sign in with your new password.",
  "signed-out-everywhere": "You were signed out on all devices.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ callbackUrl?: string; notice?: string }> }) {
  const { callbackUrl, notice } = await searchParams;
  const noticeText = notice ? NOTICES[notice] : undefined;
  if (await getSessionUser()) redirect(safeRedirectPath(callbackUrl, "/"));

  return (
    <main className="grid min-h-svh lg:h-svh lg:grid-cols-2">
      {/* On large screens the page is exactly one screen tall. On shorter windows (short:) the type and
          spacing tighten and two feature cards show instead of three; only below 470 px (tiny:) do the
          cards and the gym step aside, so nothing on the left is ever cut off or needs scrolling. */}
      <section className="relative isolate m-3 hidden min-h-0 flex-col overflow-hidden rounded-[26px] bg-hero px-10 pt-9 pb-7 text-hero-foreground short:pt-7 short:pb-5 lg:flex">
        <div aria-hidden className="pointer-events-none absolute -top-32 -right-24 -z-10 size-[28rem] rounded-full opacity-25 blur-3xl" style={{ background: "var(--brand)" }} />
        <div className="relative flex min-h-0 flex-1 flex-col">
          {/* The gym fills the space above the headline, beside and behind the cards, and never runs under the text. */}
          <GymScene className="absolute right-0 bottom-0 -z-10 h-full max-h-[640px] w-full tiny:hidden" />
          <div className="flex items-center gap-2 text-lg font-semibold">
            <BrandMark className="size-9" /> GymPilot
          </div>
          <div className="flex min-h-0 flex-1 items-center py-6 short:py-3 tiny:hidden">
            <FeatureCards className="short:h-[132px]" />
          </div>
        </div>
        <div className="mt-auto animate-rise-in pt-6 short:pt-4">
          <h2 className="type-title max-w-md sm:text-[2.25rem] short:text-[1.75rem]">Run every gym from one secure platform.</h2>
          <p className="mt-3 max-w-md text-hero-muted short:mt-2 short:text-sm">Members, memberships, payments, check-ins and classes, with each gym&apos;s data kept strictly separate.</p>
        </div>
        <div className="mt-8 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs text-hero-muted short:mt-5">
          <div className="flex flex-wrap gap-x-1">
            <span>© {new Date().getFullYear()} GymPilot.</span>
            <PoweredBy className="text-hero-muted" />
          </div>
          <LegalLinks className="text-hero-muted" />
        </div>
      </section>

      <section className="relative flex min-h-svh flex-col p-4 sm:p-6 lg:min-h-0">
        {/* For first-time visitors: what GymPilot is, help, and a demo. */}
        <PublicNav current="signin" brand="small-screens" className="animate-rise-in" />
        <div className="flex flex-1 flex-col items-center justify-center py-6">
          <Card className="w-full max-w-sm animate-rise-in">
            <CardHeader>
              <CardTitle>
                <h1 className="type-title">Sign in</h1>
              </CardTitle>
              <CardDescription>Use your staff or platform account.</CardDescription>
            </CardHeader>
            <CardContent>
              {noticeText && (
                <p role="status" className="mb-4 rounded-[14px] bg-primary/[0.06] px-3.5 py-2.5 text-sm">
                  {noticeText}
                </p>
              )}
              <LoginForm callbackUrl={safeRedirectPath(callbackUrl, "/")} />
              <p className="mt-4 text-center text-sm text-muted-foreground">
                New to GymPilot?{" "}
                <Link href="/signup" className="font-medium whitespace-nowrap text-foreground underline underline-offset-4">
                  Request a free trial
                </Link>{" "}
                or{" "}
                <Link href="/demo" className="font-medium whitespace-nowrap text-foreground underline underline-offset-4">
                  book a demo
                </Link>
                .
              </p>
            </CardContent>
          </Card>
          <div className="mt-6 flex flex-col items-center gap-2 text-muted-foreground lg:hidden">
            <LegalLinks className="justify-center" />
            <PoweredBy />
          </div>
        </div>
      </section>
    </main>
  );
}

import { BrandMark } from "@/components/layout/brand-mark";
import { LegalLinks } from "@/components/layout/legal-links";
import { PoweredBy } from "@/components/layout/powered-by";
import { GymBuddy } from "@/components/desk/gym-buddy";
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
    <main className="grid min-h-svh lg:grid-cols-2">
      <section className="relative isolate m-3 hidden flex-col justify-between overflow-hidden rounded-[26px] bg-hero p-10 text-hero-foreground lg:flex">
        <div aria-hidden className="pointer-events-none absolute -top-32 -right-24 -z-10 size-[28rem] rounded-full opacity-25 blur-3xl" style={{ background: "var(--brand)" }} />
        <div className="flex items-center gap-2 text-lg font-semibold">
          <BrandMark className="size-9" /> GymPilot
        </div>
        <div className="animate-rise-in">
          <GymBuddy night={false} className="mb-6 w-72 max-w-full" />
          <h2 className="type-title max-w-md sm:text-[2.25rem]">Run every gym from one secure platform.</h2>
          <p className="mt-3 max-w-md text-hero-muted">Members, memberships, payments, check-ins and classes, with each gym&apos;s data kept strictly separate.</p>
        </div>
        <div className="space-y-1 text-sm text-hero-muted">
          <p>© {new Date().getFullYear()} GymPilot</p>
          <PoweredBy className="text-hero-muted" />
          <LegalLinks className="pt-1 text-hero-muted" />
        </div>
      </section>

      <section className="relative flex flex-col items-center justify-center p-6">
        <Card className="w-full max-w-sm animate-rise-in">
          <CardHeader>
            <div className="mb-2 flex items-center gap-2 font-semibold lg:hidden">
              <BrandMark /> GymPilot
            </div>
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
              <Link href="/signup" className="font-medium text-foreground underline underline-offset-4">
                Request a free trial
              </Link>
            </p>
          </CardContent>
        </Card>
        <div className="mt-6 flex flex-col items-center gap-2 text-muted-foreground lg:hidden">
          <LegalLinks className="justify-center" />
          <PoweredBy />
        </div>
      </section>
    </main>
  );
}

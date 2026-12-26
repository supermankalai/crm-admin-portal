import { BrandMark } from "@/components/layout/brand-mark";
import { LegalLinks } from "@/components/layout/legal-links";
import { PoweredBy } from "@/components/layout/powered-by";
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
      <section className="relative hidden flex-col justify-between bg-zinc-950 p-10 text-white lg:flex">
        <div className="flex items-center gap-2 text-lg font-semibold">
          <BrandMark className="size-9" /> GymPilot
        </div>
        <div className="space-y-3">
          <h2 className="type-title sm:text-[2.25rem]">Run every gym from one secure platform.</h2>
          <p className="max-w-md text-zinc-400">
            Members, memberships, payments, check-ins and classes, with each gym&apos;s data kept strictly separate.
          </p>
        </div>
        <div className="space-y-1 text-sm text-zinc-500">
          <p>© {new Date().getFullYear()} GymPilot</p>
          <PoweredBy className="text-zinc-500" />
          <LegalLinks className="pt-1 text-zinc-400" />
        </div>
      </section>

      <section className="relative flex flex-col items-center justify-center p-6">
        <Card className="w-full max-w-sm">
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
              <p role="status" className="mb-4 rounded-md bg-primary/10 px-3 py-2 text-sm">
                {noticeText}
              </p>
            )}
            <LoginForm callbackUrl={safeRedirectPath(callbackUrl, "/")} />
            <p className="mt-4 text-center text-sm text-muted-foreground">
              New to GymPilot?{" "}
              <Link href="/signup" className="font-medium text-primary underline-offset-4 hover:underline">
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

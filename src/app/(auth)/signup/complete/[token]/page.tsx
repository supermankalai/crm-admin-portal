import type { Metadata } from "next";
import Link from "next/link";
import { Dumbbell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/domain/dates";
import { getSessionUser } from "@/server/auth/session";
import { getSignupLink } from "@/server/services/signup";
import { logoutAction } from "../../../actions";
import { CompleteAsUser, CompleteWithNewAccount } from "./complete-form";

export const metadata: Metadata = { title: "Finish setting up your gym", robots: { index: false } };

/** The approved trial request's link: create the owner account (or use the signed-in one) and the gym. */
export default async function CompleteSignupPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [link, user] = await Promise.all([getSignupLink(token), getSessionUser()]);

  let body: React.ReactNode;
  if (!link) {
    body = (
      <div className="grid gap-3 text-sm">
        <p className="text-muted-foreground">This sign-up link isn&apos;t valid any more. It may have been used already, or it expired (links last 7 days).</p>
        <p className="text-muted-foreground">
          Already finished? <Link href="/login" className="font-medium text-primary underline-offset-4 hover:underline">Sign in</Link>. Otherwise, reply to the approval email and we&apos;ll send a new link.
        </p>
      </div>
    );
  } else if (user && user.email !== link.email) {
    body = (
      <div className="grid gap-3 text-sm">
        <p>
          This link is for <span className="font-medium">{link.email}</span>, but you&apos;re signed in as <span className="font-medium">{user.email}</span>.
        </p>
        <form action={logoutAction}>
          <Button type="submit" variant="outline">
            Sign out and continue
          </Button>
        </form>
      </div>
    );
  } else if (user) {
    body = <CompleteAsUser token={token} gymName={link.gymName} />;
  } else if (link.hasAccount) {
    body = (
      <div className="grid gap-3 text-sm">
        <p>
          You already have an account for <span className="font-medium">{link.email}</span>. Sign in to finish setting up {link.gymName}.
        </p>
        <Button asChild>
          <Link href={`/login?callbackUrl=/signup/complete/${token}`}>Sign in to continue</Link>
        </Button>
      </div>
    );
  } else {
    body = <CompleteWithNewAccount token={token} email={link.email} defaultName={link.contactName} gymName={link.gymName} />;
  }

  return (
    <main className="mx-auto flex min-h-svh max-w-md flex-col justify-center gap-6 p-6">
      <Link href="/" className="flex items-center gap-2 font-semibold">
        <Dumbbell className="size-5 text-primary" aria-hidden /> GymPilot
      </Link>
      <Card>
        <CardHeader>
          <CardTitle>
            <h1 className="text-xl">{link ? `Set up ${link.gymName}` : "Finish setting up your gym"}</h1>
          </CardTitle>
          {link && (
            <CardDescription>
              Your request was approved: {link.planName} plan with a 14-day free trial, at <span className="font-mono">/g/{link.slug}</span>. This link works once, until{" "}
              {formatDateTime(link.expiresAt, link.timezone)}.
            </CardDescription>
          )}
        </CardHeader>
        <CardContent>{body}</CardContent>
      </Card>
    </main>
  );
}

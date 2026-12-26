import type { Metadata } from "next";
import Link from "next/link";
import { BrandMark } from "@/components/layout/brand-mark";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { INVITE_LINK_DAYS } from "@/server/services/member-app-invites";
import { CopyCode } from "./copy-code";

export const metadata: Metadata = { title: "Member app invitation", robots: { index: false }, referrer: "no-referrer" };

/**
 * Member app invite links (emailed by src/server/services/member-app-invites.ts) point here.
 * The phone app owns this path; when the link opens in a browser instead, hand the token over:
 * a button that opens the app, and the code to paste into "I have an invite from my gym".
 * The token is not looked up here: the app checks it when the member uses it.
 */
export default async function MemberAppInvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const appLink = `fitcrm://app/invite/${encodeURIComponent(token)}`;

  return (
    <main className="mx-auto flex min-h-svh max-w-md flex-col justify-center gap-6 p-6">
      <Link href="/" className="flex items-center gap-2 font-semibold">
        <BrandMark /> GymPilot
      </Link>
      <Card>
        <CardHeader>
          <CardTitle>
            <h1 className="type-title">Open the GymPilot app</h1>
          </CardTitle>
          <CardDescription>Your gym invited you to the GymPilot member app. Open this page on the phone where the app is installed.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5 text-sm">
          <a
            href={appLink}
            className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 font-medium text-primary-foreground hover:bg-primary/90"
          >
            Open in the GymPilot app
          </a>
          <div className="grid gap-2">
            <p className="font-medium">Button not working?</p>
            <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
              <li>Copy your invite code below.</li>
              <li>Open the GymPilot app and tap &ldquo;I have an invite from my gym&rdquo;.</li>
              <li>Paste the code and continue.</li>
            </ol>
            <CopyCode code={token} />
          </div>
          <p className="text-xs text-muted-foreground">Don&apos;t have the app yet? Ask your gym how to install it. An invite link stays valid for {INVITE_LINK_DAYS} days.</p>
        </CardContent>
      </Card>
    </main>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { MemberAvatar } from "@/components/members/member-avatar";
import { Panel } from "@/components/panel";
import { requireUser } from "@/server/auth/session";
import { ChangePasswordForm, SignOutEverywhere } from "./account-forms";

export const metadata: Metadata = { title: "Account & security" };

export default async function AccountPage() {
  const user = await requireUser();
  return (
    <main className="mx-auto grid max-w-2xl grid-cols-1 gap-5 p-6 sm:py-10">
      <Link href="/" className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" aria-hidden /> Back
      </Link>
      <div className="flex items-center gap-4">
        <MemberAvatar name={user.name} gymSlug="" size="lg" shape="square" />
        <div className="min-w-0">
          <h1 className="type-title">Account &amp; security</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Signed in as <span className="font-medium text-foreground">{user.name}</span> ({user.email})
          </p>
        </div>
      </div>
      <Panel title="Change password" description="Changing your password signs you out everywhere, including here." className="animate-rise-in">
        <ChangePasswordForm />
      </Panel>
      <Panel title="Sessions" description="Lost a device, or signed in somewhere public? End every session at once." className="animate-rise-in">
        <SignOutEverywhere />
      </Panel>
    </main>
  );
}

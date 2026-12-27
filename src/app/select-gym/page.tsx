import type { Metadata } from "next";
import Link from "next/link";
import type { CSSProperties } from "react";
import { ChevronRight, LogOut, Plus, ShieldCheck } from "lucide-react";
import { BrandMark } from "@/components/layout/brand-mark";
import { Panel } from "@/components/panel";
import { Button } from "@/components/ui/button";
import { initials } from "@/lib/utils";
import { ROLE_LABELS } from "@/domain/permissions";
import { requireUser } from "@/server/auth/session";
import { listMyGyms } from "@/server/services/my-gyms";
import { logoutAction } from "../(auth)/actions";

export const metadata: Metadata = { title: "Choose a gym" };

export default async function SelectGymPage() {
  const user = await requireUser();
  const gyms = await listMyGyms(user.id);

  return (
    <main className="mx-auto flex min-h-svh max-w-lg flex-col justify-center gap-5 p-6">
      <div className="flex items-center gap-2 font-semibold">
        <BrandMark /> GymPilot
      </div>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="type-title">Welcome, {user.name}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{user.email}</p>
          <Link href="/account" className="mt-0.5 inline-block text-sm font-medium underline-offset-4 hover:underline">
            Account &amp; security
          </Link>
        </div>
        <form action={logoutAction}>
          <Button variant="outline" size="sm" type="submit">
            <LogOut aria-hidden /> Log out
          </Button>
        </form>
      </div>

      {user.isSuperAdmin && (
        <Panel
          title={
            <span className="flex items-center gap-2">
              <ShieldCheck className="size-4" aria-hidden /> Platform administrator
            </span>
          }
          description="Manage gyms, plans and subscriptions."
          className="animate-rise-in"
        >
          <Button asChild className="w-full">
            <Link href="/admin">Open platform admin</Link>
          </Button>
        </Panel>
      )}

      <Panel title="Your gyms" description={gyms.length ? "Choose the gym you want to work in." : "You are not a staff member of any gym yet."} className="animate-rise-in">
        <div className="grid gap-2.5">
          {gyms.length > 0 && (
            <ul aria-label="Your gyms" className="grid gap-2">
              {gyms.map(({ gym, role }, i) => (
                <li key={gym.id} className="animate-row-in" style={{ "--i": i } as CSSProperties}>
                  <Link
                    href={`/g/${gym.slug}/dashboard`}
                    className="lift flex items-center gap-3 rounded-[16px] border bg-card p-3 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
                  >
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl text-sm font-semibold text-white" style={{ backgroundColor: gym.brandColor }} aria-hidden>
                      {initials(gym.name)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{gym.name}</span>
                      <span className="block text-[13px] text-muted-foreground">{ROLE_LABELS[role]}</span>
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <Button asChild variant="outline" className="w-full">
            <Link href="/signup">
              <Plus aria-hidden /> Request a new gym
            </Link>
          </Button>
        </div>
      </Panel>
    </main>
  );
}

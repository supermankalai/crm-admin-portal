import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { joinFormGym } from "@/server/services/marketing/join-form";
import { JoinForm } from "./join-form";

/** Public "Book your free trial" page for a gym (docs/MARKETING.md). Linked from ads, bio links and the QR poster. */

type Props = { params: Promise<{ gymSlug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const gym = await joinFormGym((await params).gymSlug);
  return { title: gym ? `Free trial at ${gym.name}` : "Free trial", robots: { index: false } };
}

export default async function JoinPage({ params, searchParams }: Props) {
  const { gymSlug } = await params;
  const gym = await joinFormGym(gymSlug);
  if (!gym) notFound();
  const q = await searchParams;
  const color = gym.brandColor && /^#[0-9a-fA-F]{6}$/.test(gym.brandColor) ? gym.brandColor : null;

  return (
    <main className="mx-auto flex min-h-svh w-full max-w-md flex-col gap-6 px-4 py-8">
      <header className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl text-lg font-bold text-white" style={{ backgroundColor: color ?? "var(--brand)" }} aria-hidden>
          {gym.name.slice(0, 1).toUpperCase()}
        </span>
        <p className="text-lg font-semibold">{gym.name}</p>
      </header>
      {gym.open ? (
        <>
          <div className="animate-rise-in">
            <h1 className="type-title">Book your free trial</h1>
            <p className="mt-1 text-muted-foreground">Leave your details and we&apos;ll message you to fix a time.</p>
          </div>
          <JoinForm slug={gymSlug} gymName={gym.name} src={one(q.src).slice(0, 40)} campaign={one(q.c).slice(0, 120)} referral={one(q.ref).slice(0, 20)} color={color} />
        </>
      ) : (
        <div className="rounded-[22px] border bg-card p-6 shadow-card">
          <h1 className="type-title">Online sign-up isn&apos;t open right now.</h1>
          <p className="mt-2 text-muted-foreground">Please call or visit the gym.</p>
        </div>
      )}
    </main>
  );
}

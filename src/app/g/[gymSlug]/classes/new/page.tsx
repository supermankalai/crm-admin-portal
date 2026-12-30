import { gymBase } from "@/lib/gym-url";
import type { Metadata } from "next";
import Link from "next/link";
import { AccessDenied } from "@/components/access-denied";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/panel";
import { isDateString } from "@/domain/dates";
import { listClassSetup } from "@/server/services/classes/setup";
import { liveSessionsAvailable } from "@/server/services/live/join";
import { todayFor } from "@/server/services/members/shared";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { SessionForm } from "./session-form";

export const metadata: Metadata = { title: "Schedule class" };

export default async function NewSessionPage({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<{ date?: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "classes.manage")) return <AccessDenied what="scheduling classes" />;
  if (!ctx.access.writable || ctx.supportSessionId) return <AccessDenied what="scheduling classes while the gym is read-only" />;
  const setup = await listClassSetup(ctx);
  // "Schedule one" on an empty day of the timetable opens with that day filled in (never a past day).
  const today = todayFor(ctx);
  const asked = (await searchParams).date;
  const date = asked && isDateString(asked) && asked >= today ? asked : today;
  const canScheduleOnline = liveSessionsAvailable(ctx);
  // Online classes need no room.
  const ready = setup.classTypes.length && (setup.rooms.length || canScheduleOnline) && setup.trainers.length;
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Schedule a class" description="Trainer and room double-booking is checked automatically." />
      {ready ? (
        <SessionForm gymSlug={ctx.gym.slug} setup={setup} today={today} date={date} canScheduleOnline={canScheduleOnline} />
      ) : (
        <Panel>
          <EmptyState
            title="Set up class types and rooms first"
            description="You need at least one class type, one room and one trainer."
            action={
              <Button asChild>
                <Link href={`${gymBase(ctx.gym.slug)}/classes/setup`}>Class types &amp; rooms</Link>
              </Button>
            }
          />
        </Panel>
      )}
    </div>
  );
}

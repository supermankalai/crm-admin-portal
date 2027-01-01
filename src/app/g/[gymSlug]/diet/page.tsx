import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Salad } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/panel";
import { StatusDot } from "@/components/status-dot";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Segmented } from "@/components/ui/segmented";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/domain/dates";
import { DIET_GOAL_LABELS, PLAN_FOOD_TYPE_LABELS } from "@/domain/diet";
import { gymBase } from "@/lib/gym-url";
import { listDietPlans } from "@/server/services/diet/plans";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { DietTabs, PLAN_STATUS } from "./diet-shared";

export const metadata: Metadata = { title: "Diet plans" };

const STATUSES = ["ACTIVE", "DRAFT", "ARCHIVED"] as const;
type Status = (typeof STATUSES)[number];
const KINDS = { templates: "Templates", members: "Given to members" } as const;
type Kind = keyof typeof KINDS;

/** Diet plans: managers and owners see the whole gym; trainers their own and their clients'. */
export default async function DietPlansPage({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<{ status?: string; trainer?: string; kind?: string; q?: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "workouts.manage")) return <AccessDenied what="diet plans" />;
  const sp = await searchParams;
  const status = (STATUSES as readonly string[]).includes(sp.status ?? "") ? (sp.status as Status) : undefined;
  const kind = sp.kind === "templates" || sp.kind === "members" ? (sp.kind as Kind) : undefined;
  const q = sp.q?.trim().slice(0, 60) || undefined;
  const { plans, trainers } = await listDietPlans(ctx, { status, kind, q, trainerId: sp.trainer || undefined });
  const base = `${gymBase(ctx.gym.slug)}/diet`;
  const canWrite = ctx.access.writable && !ctx.supportSessionId;
  const qs = (k?: Kind) => `${base}?${new URLSearchParams({ ...(k ? { kind: k } : {}), ...(status ? { status } : {}), ...(sp.trainer ? { trainer: sp.trainer } : {}), ...(q ? { q } : {}) })}`;

  return (
    <>
      <PageHeader
        title="Diet plans"
        description="Build a plan once as a template, then give a copy to each client. Members tick their meals in the app."
        actions={
          canWrite && (
            <Button asChild>
              <Link href={`${base}/new`}>
                <Plus aria-hidden /> New diet plan
              </Link>
            </Button>
          )
        }
      />
      <DietTabs gymSlug={ctx.gym.slug} active="plans" plans={plans.length} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Segmented label="Which plans" active={kind ?? "all"} items={[{ key: "all", label: "All", href: qs() }, ...(Object.keys(KINDS) as Kind[]).map((k) => ({ key: k, label: KINDS[k], href: qs(k) }))]} className="min-w-0 shrink" />
        <form className="flex flex-wrap items-center gap-2" role="search">
          {kind && <input type="hidden" name="kind" value={kind} />}
          <Input name="q" defaultValue={q ?? ""} placeholder="Plan or member name" aria-label="Search plans" className="w-52" />
          <NativeSelect name="status" defaultValue={status ?? ""} aria-label="Status" className="w-36">
            <option value="">Any status</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {PLAN_STATUS[s].label}
              </option>
            ))}
          </NativeSelect>
          {trainers.length > 1 && (
            <NativeSelect name="trainer" defaultValue={sp.trainer ?? ""} aria-label="Trainer" className="w-44">
              <option value="">All trainers</option>
              {trainers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </NativeSelect>
          )}
          <Button type="submit" variant="outline">
            Show plans
          </Button>
        </form>
      </div>
      <Panel body="flush">
        {plans.length === 0 ? (
          <EmptyState
            icon={<Salad />}
            title={kind || status || q || sp.trainer ? "No plans match" : "No diet plans yet"}
            description={kind || status || q || sp.trainer ? "Try other filters." : "Start with a template, like Fat loss veg. The food library already has 34 Indian foods with photos."}
            action={
              canWrite && !(kind || status || q || sp.trainer) ? (
                <Button asChild>
                  <Link href={`${base}/new`}>
                    <Plus aria-hidden /> New diet plan
                  </Link>
                </Button>
              ) : undefined
            }
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Plan</TableHead>
                <TableHead>For</TableHead>
                <TableHead>Trainer</TableHead>
                <TableHead className="text-right">Calories</TableHead>
                <TableHead className="text-right">Protein</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Updated</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {plans.map((p) => (
                <TableRow key={p.id}>
                  <TableCell>
                    <Link href={`${base}/${p.id}`} className="font-medium hover:underline">
                      {p.title}
                    </Link>
                    <div className="text-xs text-muted-foreground">
                      {DIET_GOAL_LABELS[p.goal]}, {PLAN_FOOD_TYPE_LABELS[p.foodType].toLowerCase()}
                    </div>
                  </TableCell>
                  <TableCell className="text-sm">{p.member ? p.member.name : <span className="text-muted-foreground">Template</span>}</TableCell>
                  <TableCell className="text-sm">{p.trainer}</TableCell>
                  <TableCell className="text-right tabular-nums">{p.kcalTarget.toLocaleString("en-IN")} kcal</TableCell>
                  <TableCell className="text-right tabular-nums">{p.proteinTargetG} g</TableCell>
                  <TableCell>
                    <StatusDot tone={PLAN_STATUS[p.status].tone}>{PLAN_STATUS[p.status].label}</StatusDot>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">{formatDateTime(new Date(p.updatedAt), ctx.gym.timezone)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Panel>
    </>
  );
}

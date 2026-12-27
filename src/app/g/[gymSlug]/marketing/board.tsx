"use client";

import { gymBase } from "@/lib/gym-url";
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { StatusDot } from "@/components/status-dot";
import { LEAD_SOURCE_LABELS, LEAD_STAGE_LABELS, LEAD_STAGES, type LeadSource, type LeadStage } from "@/domain/marketing";
import { cn } from "@/lib/utils";
import { moveStageAction } from "./actions";

export type BoardCard = {
  id: string;
  name: string;
  source: LeadSource;
  assignedTo: string | null;
  followUp: string | null;
  overdue: boolean;
  autoLabel: string | null;
  amount: string | null;
  test?: boolean;
  /** "Weight loss, mornings", or null. */
  goalLine: string | null;
  /** "12 min", "Yesterday", "16 Dec". */
  age: string;
};

/**
 * Six columns, one per stage. Cards drag between columns (the server decides what's allowed and
 * says why when not); every card is also a link, so keyboard users open it and act there.
 */
export function LeadBoard({ gymSlug, columns, canMove }: { gymSlug: string; columns: Record<LeadStage, BoardCard[]>; canMove: boolean }) {
  const router = useRouter();
  const [dragging, setDragging] = useState<{ id: string; from: LeadStage } | null>(null);
  const [over, setOver] = useState<LeadStage | null>(null);
  const [pending, start] = useTransition();

  const drop = (to: LeadStage) => {
    const d = dragging;
    setDragging(null);
    setOver(null);
    if (!d || d.from === to) return;
    start(async () => {
      const r = await moveStageAction(gymSlug, { leadId: d.id, stage: to });
      if (!r.ok) toast.error(r.error);
      router.refresh();
    });
  };

  return (
    <div className={cn("grid items-start gap-3 overflow-x-auto pb-2 [grid-template-columns:repeat(6,minmax(13.5rem,1fr))]", pending && "opacity-70")}>
      {LEAD_STAGES.map((stage) => (
        <section
          key={stage}
          aria-label={LEAD_STAGE_LABELS[stage]}
          className={cn("flex min-h-40 flex-col gap-2 rounded-[20px] bg-foreground/[0.035] p-2 transition-shadow dark:bg-foreground/[0.06]", over === stage && "ring-2 ring-ring")}
          onDragOver={(e) => {
            if (!dragging) return;
            e.preventDefault();
            setOver(stage);
          }}
          onDragLeave={() => setOver((o) => (o === stage ? null : o))}
          onDrop={(e) => {
            e.preventDefault();
            drop(stage);
          }}
        >
          <h3 className="flex items-baseline gap-2 px-2 pt-1.5 text-sm font-semibold">
            {LEAD_STAGE_LABELS[stage]}
            <span className="text-[13px] font-normal text-muted-foreground tabular-nums">{columns[stage].length}</span>
            {(stage === "JOINED" || stage === "LOST") && <span className="ml-auto text-xs font-normal text-muted-foreground">Last 30 days</span>}
          </h3>
          {columns[stage].map((c) => (
            <Link
              key={c.id}
              href={`${gymBase(gymSlug)}/marketing/leads/${c.id}`}
              draggable={canMove}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                setDragging({ id: c.id, from: stage });
              }}
              onDragEnd={() => {
                setDragging(null);
                setOver(null);
              }}
              className="lift grid min-w-0 grid-cols-1 gap-1 rounded-[16px] border bg-card p-3 text-sm shadow-card outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 truncate font-semibold">{c.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{c.age}</span>
              </span>
              {c.goalLine && <span className="text-[12.5px] text-muted-foreground">{c.goalLine}</span>}
              {c.followUp && (
                <StatusDot tone={c.overdue ? "bad" : "warn"} className="mt-1.5 font-medium whitespace-normal text-foreground">
                  {c.overdue ? `Overdue, ${c.followUp}` : `Follow up ${c.followUp}`}
                </StatusDot>
              )}
              {(c.autoLabel || c.amount || c.test) && (
                <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                  {c.test && <StatusDot tone="warn">Test lead</StatusDot>}
                  {c.autoLabel && <StatusDot tone="info">{c.autoLabel}</StatusDot>}
                  {c.amount && <StatusDot tone="good">{c.amount}</StatusDot>}
                </span>
              )}
              <span className="mt-2 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <StatusDot tone="neutral" className="text-xs">
                  {LEAD_SOURCE_LABELS[c.source]}
                </StatusDot>
                <span className="truncate">{c.assignedTo ?? "Unassigned"}</span>
              </span>
            </Link>
          ))}
        </section>
      ))}
    </div>
  );
}

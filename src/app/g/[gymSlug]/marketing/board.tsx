"use client";

import { gymBase } from "@/lib/gym-url";
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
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
    <div className={cn("grid gap-3 overflow-x-auto pb-2 [grid-template-columns:repeat(6,minmax(14rem,1fr))]", pending && "opacity-70")}>
      {LEAD_STAGES.map((stage) => (
        <section
          key={stage}
          aria-label={LEAD_STAGE_LABELS[stage]}
          className={cn("flex min-h-40 flex-col gap-2 rounded-xl border bg-muted/40 p-2", over === stage && "ring-2 ring-primary")}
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
          <h2 className="flex items-center justify-between px-1 text-sm font-semibold">
            {LEAD_STAGE_LABELS[stage]}
            <span className="text-xs font-normal text-muted-foreground tabular-nums">{columns[stage].length}</span>
          </h2>
          {(stage === "JOINED" || stage === "LOST") && <p className="px-1 text-xs text-muted-foreground">Last 30 days</p>}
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
              className="grid gap-1 rounded-lg border bg-card p-2.5 text-sm shadow-xs outline-none hover:border-primary focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="font-medium">{c.name}</span>
              <span className="flex flex-wrap items-center gap-1">
                <Badge variant="outline" className="font-normal">
                  {LEAD_SOURCE_LABELS[c.source]}
                </Badge>
                {c.test && <Badge variant="warning">Test</Badge>}
                {c.autoLabel && <Badge variant="info">{c.autoLabel}</Badge>}
                {c.amount && <Badge variant="success">{c.amount}</Badge>}
              </span>
              {c.followUp && <span className={cn("text-xs", c.overdue ? "font-medium text-destructive" : "text-muted-foreground")}>{c.overdue ? `Overdue: ${c.followUp}` : `Next: ${c.followUp}`}</span>}
              <span className="text-xs text-muted-foreground">{c.assignedTo ?? "Unassigned"}</span>
            </Link>
          ))}
        </section>
      ))}
    </div>
  );
}

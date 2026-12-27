import { Sparkles } from "lucide-react";

/** Shown wherever a plan limit or feature flag blocks something. */
export function UpgradeNotice({ message, canManageBilling }: { message: string; canManageBilling: boolean }) {
  return (
    <div role="status" className="flex items-start gap-3 rounded-[14px] border border-warn/50 bg-warn/10 p-4 text-sm">
      <Sparkles className="mt-0.5 size-4 shrink-0 text-warn-text" aria-hidden />
      <div>
        <p className="font-medium">{message}</p>
        <p className="mt-1 text-muted-foreground">
          {canManageBilling
            ? "To upgrade, contact the GymPilot team. Plan changes take effect immediately."
            : "Ask your gym owner to upgrade the plan."}
        </p>
      </div>
    </div>
  );
}

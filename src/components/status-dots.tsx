import { StatusDot } from "@/components/status-dot";
import { gymStatusView, subscriptionStatusView } from "@/domain/status-views";

export function GymStatusDot({ status, className }: { status: string; className?: string }) {
  const s = gymStatusView(status);
  return (
    <StatusDot tone={s.tone} className={className}>
      {s.label}
    </StatusDot>
  );
}

export function SubscriptionStatusDot({ status, className }: { status: string; className?: string }) {
  const s = subscriptionStatusView(status);
  return (
    <StatusDot tone={s.tone} className={className}>
      {s.label}
    </StatusDot>
  );
}

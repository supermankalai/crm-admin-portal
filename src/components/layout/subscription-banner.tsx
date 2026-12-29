import { Lock } from "lucide-react";
import { READ_ONLY_MESSAGES, type SubscriptionAccess } from "@/domain/subscription-access";
import { TrialStrip } from "@/components/layout/trial-strip";

/**
 * Read-only banner (expired / suspended) or the trial strip. Rendered by the gym layout.
 * trialHidden: someone pressed Hide on the strip in the last day.
 */
export function SubscriptionBanner({
  access,
  canManageBilling,
  gymSlug,
  billingHref,
  trialHidden,
}: {
  access: SubscriptionAccess;
  canManageBilling: boolean;
  gymSlug: string;
  billingHref: string;
  trialHidden: boolean;
}) {
  if (!access.writable && access.reason) {
    return (
      <div role="status" className="flex items-start gap-3 border-b border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 md:px-6 dark:text-amber-200">
        <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
        <p>
          <span className="font-semibold">Read-only mode. </span>
          {READ_ONLY_MESSAGES[access.reason]}
          {canManageBilling ? " Contact the platform team to renew." : " Ask your gym owner to renew the subscription."}
        </p>
      </div>
    );
  }
  if (access.isTrial && access.daysRemaining !== null) {
    const days = Math.max(access.daysRemaining, 0);
    if (trialHidden) return null;
    return <TrialStrip gymSlug={gymSlug} days={days} billingHref={canManageBilling ? billingHref : undefined} canHide={days > 1} />;
  }
  return null;
}

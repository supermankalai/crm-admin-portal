"use client";

import Link from "next/link";
import { useState } from "react";
import { X } from "lucide-react";
import { TRIAL_STRIP_HIDE_MS, trialStripCookie } from "@/domain/subscription-access";

/** A thin line with the trial's days left. Hide keeps it away for a day (not on the last day). */
export function TrialStrip({ gymSlug, days, billingHref, canHide }: { gymSlug: string; days: number; billingHref?: string; canHide: boolean }) {
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  return (
    <div role="status" className="relative flex min-h-9 items-center justify-center gap-3 border-b border-orange-200/70 bg-orange-50 px-12 py-1.5 text-center text-[13px] text-orange-950 dark:border-orange-400/20 dark:bg-orange-500/10 dark:text-orange-100">
      <p>
        Free trial: <span className="font-semibold">{days === 0 ? "ends today" : `${days} day${days === 1 ? "" : "s"} left`}</span>.
        {billingHref && (
          <>
            {" "}
            <Link href={billingHref} className="font-semibold underline underline-offset-2 hover:no-underline">
              Choose a plan
            </Link>
          </>
        )}
      </p>
      {canHide && (
        <button
          type="button"
          aria-label="Hide for a day"
          title="Hide for a day"
          onClick={() => {
            document.cookie = `${trialStripCookie(gymSlug)}=${Date.now()}; path=/; max-age=${TRIAL_STRIP_HIDE_MS / 1000}; samesite=lax`;
            setHidden(true);
          }}
          className="absolute right-3 grid size-7 place-items-center rounded-full hover:bg-orange-900/10 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:hover:bg-white/10"
        >
          <X className="size-4" aria-hidden />
        </button>
      )}
    </div>
  );
}

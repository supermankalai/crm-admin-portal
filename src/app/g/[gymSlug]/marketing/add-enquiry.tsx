"use client";

import { useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { leadFormOptionsAction } from "./actions";
import { LeadDialog } from "./lead-forms";

type Options = { staff: { id: string; name: string }[]; plans: { id: string; name: string }[]; canAssignOthers: boolean; autoFirstReply: boolean };

/**
 * "Add enquiry" in the top bar: the Add lead form, from any page. Its staff and plan lists load the
 * first time it is pressed, so other pages don't pay for them.
 */
export function AddEnquiryButton({ gymSlug, timezone }: { gymSlug: string; timezone: string }) {
  const [options, setOptions] = useState<Options | null>(null);
  const [loading, setLoading] = useState(false);

  return (
    <LeadDialog
      gymSlug={gymSlug}
      timezone={timezone}
      staff={options?.staff ?? []}
      plans={options?.plans ?? []}
      canAssignOthers={options?.canAssignOthers ?? false}
      autoFirstReply={options?.autoFirstReply ?? false}
      trigger={(open) => (
        <Button
          variant="outline"
          className="hidden md:inline-flex"
          disabled={loading}
          onClick={async () => {
            if (options) return open();
            setLoading(true);
            const r = await leadFormOptionsAction(gymSlug, {});
            setLoading(false);
            if (!r.ok) {
              toast.error(r.error);
              return;
            }
            setOptions(r.data);
            open();
          }}
        >
          {loading ? <Loader2 className="animate-spin" aria-hidden /> : <Plus aria-hidden />} Add enquiry
        </Button>
      )}
    />
  );
}

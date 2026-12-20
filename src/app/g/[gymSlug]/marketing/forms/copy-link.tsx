"use client";

import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

export function CopyLink({ url }: { url: string }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <code className="min-w-0 truncate rounded bg-muted px-2 py-1 text-xs">{url}</code>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            toast.success("Link copied.");
          } catch {
            toast.error("Couldn't copy. Select the link and copy it.");
          }
        }}
      >
        <Copy aria-hidden /> Copy
      </Button>
    </span>
  );
}

"use client";

import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

export function CopyCode({ code }: { code: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <code className="min-w-0 flex-1 break-all rounded bg-muted px-2 py-1.5 font-mono text-xs select-all">{code}</code>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(code);
            toast.success("Code copied.");
          } catch {
            toast.error("Couldn't copy. Select the code and copy it.");
          }
        }}
      >
        <Copy aria-hidden /> Copy code
      </Button>
    </div>
  );
}

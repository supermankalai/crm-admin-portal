import { cn } from "@/lib/utils";

/** The "Powered by Aatralx.com" credit shown on public pages, the app sidebar and in emails. */
export const POWERED_BY = { label: "Aatralx.com", url: "https://aatralx.com" } as const;

export function PoweredBy({ className }: { className?: string }) {
  return (
    <p className={cn("text-xs text-muted-foreground", className)}>
      Powered by{" "}
      <a href={POWERED_BY.url} target="_blank" rel="noopener noreferrer" className="font-medium underline-offset-4 hover:underline">
        {POWERED_BY.label}
      </a>
    </p>
  );
}

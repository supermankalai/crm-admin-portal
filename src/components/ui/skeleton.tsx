import { cn } from "@/lib/utils";

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("animate-shimmer rounded-xl bg-muted", className)} {...props} />;
}

export { Skeleton };

import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex w-fit shrink-0 items-center justify-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground",
        secondary: "border-transparent bg-secondary text-secondary-foreground",
        outline: "text-foreground",
        success: "border-transparent bg-secondary text-secondary-foreground before:size-1.5 before:shrink-0 before:rounded-full before:bg-good before:content-['']",
        warning: "border-transparent bg-secondary text-secondary-foreground before:size-1.5 before:shrink-0 before:rounded-full before:bg-warn before:content-['']",
        info: "border-transparent bg-secondary text-secondary-foreground before:size-1.5 before:shrink-0 before:rounded-full before:bg-ring before:content-['']",
        danger: "border-transparent bg-secondary text-secondary-foreground before:size-1.5 before:shrink-0 before:rounded-full before:bg-bad before:content-['']",
      },
    },
    defaultVariants: { variant: "default" },
  }
);

function Badge({
  className,
  variant,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };

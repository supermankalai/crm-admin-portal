import { Badge } from "@/components/ui/badge";

/** Made with Razorpay test keys: no real money was taken. Staff can delete these. */
export function TestBadge() {
  return (
    <Badge variant="warning" className="ml-1.5 align-middle" title="Made with Razorpay test keys: no real money was taken">
      Test
    </Badge>
  );
}

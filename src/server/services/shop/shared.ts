import "server-only";
import { assertFeature, hasFeature } from "@/server/plan/limits";
import type { TenantContext } from "@/server/tenant/types";

/** The gym shop is a plan feature ("Gym shop"). */
export function shopAvailable(ctx: TenantContext): boolean {
  return hasFeature(ctx, "shop");
}

/** Throws FeatureNotInPlanError when the gym's plan has no shop. */
export function assertShop(ctx: TenantContext): void {
  assertFeature(ctx, "shop");
}

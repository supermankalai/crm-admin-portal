import "server-only";
import { withAnonymous } from "@/server/db/context";
import { resolveTenantByGymId } from "@/server/tenant/resolve";
import type { TenantContext } from "@/server/tenant/types";

/**
 * The context purchase work runs in: the gym's owner. Members and Razorpay can't write memberships,
 * invoices or payments, so after the caller is verified (member token, signed pay link + checkout
 * signature, or webhook HMAC) the server acts as the owner, scoped to that one gym. Null when the gym
 * hasn't set up online payments or has no active owner.
 */
export async function onlinePayContext(gymId: string): Promise<TenantContext | null> {
  const [owner] = await withAnonymous((tx) => tx.$queryRaw<{ user_id: string; name: string; email: string }[]>`SELECT * FROM app_online_pay_owner(${gymId})`);
  if (!owner) return null;
  return resolveTenantByGymId({ id: owner.user_id, name: owner.name, email: owner.email, isSuperAdmin: false }, gymId);
}

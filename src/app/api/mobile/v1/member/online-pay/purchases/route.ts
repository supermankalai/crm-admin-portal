import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { startPurchase } from "@/server/services/online-pay/purchases";

/** Price, plan and start day come from the server; the app only opens the returned link. */
export const POST = mobileRoute(api.memberStartPurchase, async ({ auth, body, meta }) => {
  const { purchaseId, payUrl } = await startPurchase(auth.member, body, meta);
  return { purchaseId, payUrl };
});

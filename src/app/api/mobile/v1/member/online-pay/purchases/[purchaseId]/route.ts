import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { purchaseStatus } from "@/server/services/online-pay/purchases";

export const GET = mobileRoute(api.memberPurchase, async ({ auth, params }) => purchaseStatus(auth.member, params.purchaseId));

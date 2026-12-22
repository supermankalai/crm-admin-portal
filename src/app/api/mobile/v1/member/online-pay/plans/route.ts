import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { listOnlinePlans } from "@/server/services/online-pay/purchases";

export const GET = mobileRoute(api.memberOnlinePlans, async ({ auth }) => listOnlinePlans(auth.member));

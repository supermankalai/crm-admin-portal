import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { approveFreezeRequest } from "@/server/services/members/freeze-requests";

export const POST = mobileRoute(api.staffFreezeApprove, async ({ auth, params, meta }) => approveFreezeRequest(auth.staff, params.requestId, meta));

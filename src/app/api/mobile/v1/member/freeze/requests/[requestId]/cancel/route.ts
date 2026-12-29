import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { cancelFreezeRequest } from "@/server/services/members/freeze-requests";

export const POST = mobileRoute(api.memberFreezeCancel, async ({ auth, params, meta }) => cancelFreezeRequest(auth.member, params.requestId, meta));

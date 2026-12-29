import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { requestFreeze } from "@/server/services/members/freeze-requests";

export const POST = mobileRoute(api.memberFreezeRequest, async ({ auth, body, meta }) => requestFreeze(auth.member, body, meta));

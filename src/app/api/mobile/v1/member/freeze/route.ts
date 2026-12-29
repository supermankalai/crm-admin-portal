import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { memberFreezeInfo } from "@/server/services/members/freeze-requests";

export const GET = mobileRoute(api.memberFreeze, async ({ auth }) => memberFreezeInfo(auth.member));

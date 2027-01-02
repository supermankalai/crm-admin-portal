import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { setDayType } from "@/server/services/diet/member";

export const PUT = mobileRoute(api.memberDietDayType, ({ auth, body }) => setDayType(auth.member, body));

import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { setWater } from "@/server/services/diet/member";

export const PUT = mobileRoute(api.memberDietWater, ({ auth, body }) => setWater(auth.member, body));

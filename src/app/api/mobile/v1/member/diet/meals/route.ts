import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { logMeal } from "@/server/services/diet/member";

export const POST = mobileRoute(api.memberLogMeal, ({ auth, body }) => logMeal(auth.member, body));

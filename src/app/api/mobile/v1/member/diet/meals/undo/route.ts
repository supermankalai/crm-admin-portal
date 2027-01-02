import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { undoMealLog } from "@/server/services/diet/member";

export const POST = mobileRoute(api.memberUndoMeal, ({ auth, body }) => undoMealLog(auth.member, body));

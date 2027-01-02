import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { uploadMealPhoto } from "@/server/services/diet/member";

export const POST = mobileRoute(api.memberMealPhoto, ({ auth, params, body, file }) => uploadMealPhoto(auth.member, { mealId: params.mealId, onDate: body.onDate }, file));

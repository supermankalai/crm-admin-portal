import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { dietCheck } from "@/server/services/diet/plans";

export const GET = mobileRoute(api.trainerDietCheck, ({ auth }) => dietCheck(auth.staff));

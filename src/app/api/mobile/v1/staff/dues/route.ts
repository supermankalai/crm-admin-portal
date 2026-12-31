import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { staffDues } from "@/server/services/staff-app";

export const GET = mobileRoute(api.staffDues, ({ auth, query }) => staffDues(auth.staff, query));

import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { staffCheckIns } from "@/server/services/staff-app";

export const GET = mobileRoute(api.staffCheckIns, ({ auth, query }) => staffCheckIns(auth.staff, query));

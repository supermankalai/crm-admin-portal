import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { staffExtend } from "@/server/services/staff-app";

export const POST = mobileRoute(api.staffExtend, ({ auth, body, meta }) => staffExtend(auth.staff, body, meta));

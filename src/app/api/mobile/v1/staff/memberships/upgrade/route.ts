import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { staffUpgrade } from "@/server/services/staff-app";

export const POST = mobileRoute(api.staffUpgrade, ({ auth, body, meta }) => staffUpgrade(auth.staff, body, meta));

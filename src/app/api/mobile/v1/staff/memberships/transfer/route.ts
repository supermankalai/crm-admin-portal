import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { staffTransfer } from "@/server/services/staff-app";

export const POST = mobileRoute(api.staffTransfer, ({ auth, body, meta }) => staffTransfer(auth.staff, body, meta));

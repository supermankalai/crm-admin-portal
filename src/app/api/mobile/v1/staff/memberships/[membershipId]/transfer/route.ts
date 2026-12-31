import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { staffTransferOptions } from "@/server/services/staff-app";

export const GET = mobileRoute(api.staffTransferOptions, ({ auth, params }) => staffTransferOptions(auth.staff, params.membershipId));

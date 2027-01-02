import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { staffExtendOptions } from "@/server/services/staff-app";

export const GET = mobileRoute(api.staffExtendOptions, ({ auth, params }) => staffExtendOptions(auth.staff, params.membershipId));

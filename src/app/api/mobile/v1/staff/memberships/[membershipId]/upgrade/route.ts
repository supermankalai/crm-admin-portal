import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { staffUpgradeOptions } from "@/server/services/staff-app";

export const GET = mobileRoute(api.staffUpgradeOptions, ({ auth, params }) => staffUpgradeOptions(auth.staff, params.membershipId));

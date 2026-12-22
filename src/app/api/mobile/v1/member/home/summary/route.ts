import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { memberHomeSummary } from "@/server/services/member-home";

export const GET = mobileRoute(api.memberHomeSummary, async ({ auth }) => memberHomeSummary(auth.member));

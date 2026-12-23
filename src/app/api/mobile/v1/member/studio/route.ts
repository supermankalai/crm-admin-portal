import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { memberStudioCatalog } from "@/server/services/studio/member";

export const GET = mobileRoute(api.memberStudio, async ({ auth }) => memberStudioCatalog(auth.member));

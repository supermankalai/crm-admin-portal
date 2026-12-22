import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { memberHomeBanners } from "@/server/services/member-home";

export const GET = mobileRoute(api.memberHomeBanners, async ({ auth }) => memberHomeBanners(auth.member));

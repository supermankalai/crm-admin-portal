import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { memberReferrals } from "@/server/services/marketing/guest-pass";

export const GET = mobileRoute(api.memberReferrals, async ({ auth }) => memberReferrals(auth.member));

import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { sendGuestPass } from "@/server/services/marketing/guest-pass";

export const POST = mobileRoute(api.memberGuestPass, async ({ auth, body, meta }) => sendGuestPass(auth.member, body, meta));

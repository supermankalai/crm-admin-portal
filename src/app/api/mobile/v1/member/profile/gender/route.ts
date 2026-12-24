import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { setOwnGender } from "@/server/services/member-profile";

export const PUT = mobileRoute(api.memberProfileGender, ({ auth, body, meta }) => setOwnGender(auth.member, body.gender, meta));

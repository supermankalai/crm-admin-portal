import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { followUpList } from "@/server/services/marketing/follow-ups";

/** Who to call: Overdue, Today or Tomorrow, for "mine" or "everyone" (the role's default when not given). */
export const GET = mobileRoute(api.staffFollowUps, ({ auth, query }) => followUpList(auth.staff, query));

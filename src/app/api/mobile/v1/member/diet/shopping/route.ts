import { api } from "@fitcrm/shared/api/contract";
import { mobileShopping } from "@/server/mobile/diet";
import { mobileRoute } from "@/server/mobile/route";
import { memberShopping } from "@/server/services/diet/member";

export const GET = mobileRoute(api.memberDietShopping, async ({ auth, query }) =>
  mobileShopping(await memberShopping(auth.member, query.days === "3" ? 3 : 7), { userId: auth.member.user.id, gymId: auth.member.gym.id }),
);

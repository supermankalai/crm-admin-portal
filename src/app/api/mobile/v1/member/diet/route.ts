import { api } from "@fitcrm/shared/api/contract";
import { mobileDiet } from "@/server/mobile/diet";
import { mobileRoute } from "@/server/mobile/route";
import { memberDiet } from "@/server/services/diet/member";

export const GET = mobileRoute(api.memberDiet, async ({ auth, query }) => mobileDiet(await memberDiet(auth.member, query.date), { userId: auth.member.user.id, gymId: auth.member.gym.id }));

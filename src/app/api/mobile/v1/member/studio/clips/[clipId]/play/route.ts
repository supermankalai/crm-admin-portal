import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { memberStudioPlay } from "@/server/services/studio/member";

/** Checks the member may play the clip, records the play, and returns a 5-minute link. */
export const POST = mobileRoute(api.memberStudioPlay, async ({ auth, params }) => memberStudioPlay(auth.member, params.clipId));

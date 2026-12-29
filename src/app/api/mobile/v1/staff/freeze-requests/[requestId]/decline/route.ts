import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { declineFreezeRequest } from "@/server/services/members/freeze-requests";

export const POST = mobileRoute(api.staffFreezeDecline, async ({ auth, params, body, meta }) => declineFreezeRequest(auth.staff, params.requestId, body.note, meta).then(() => ({ ok: true as const })));

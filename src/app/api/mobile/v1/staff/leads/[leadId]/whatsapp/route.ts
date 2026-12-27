import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { logActivity } from "@/server/services/marketing/leads";

/** Logs the WhatsApp chat (as the web's WhatsApp button does) and returns its wa.me link. */
export const POST = mobileRoute(api.staffLeadWhatsapp, ({ auth, params, meta }) => logActivity(auth.staff, { leadId: params.leadId, kind: "WHATSAPP", body: "" }, meta));

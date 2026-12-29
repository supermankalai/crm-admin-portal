import { api } from "@fitcrm/shared/api/contract";
import { leadInputSchema } from "@/lib/validation/marketing";
import { mobileRoute } from "@/server/mobile/route";
import { createLead } from "@/server/services/marketing/leads";

/**
 * Add enquiry from the phone's Quick actions: the web Add lead with only the form's fields. The
 * lead is assigned to whoever added it; the same number again goes on its open enquiry.
 */
export const POST = mobileRoute(api.staffLeadCreate, ({ auth, body, meta }) =>
  createLead(auth.staff, leadInputSchema.parse({ ...body, marketingConsent: false, followUp: null }), meta)
);

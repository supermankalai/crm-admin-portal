import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { profitSnapshot } from "@/server/services/expenses/profit";

export const GET = mobileRoute(api.staffProfit, ({ auth }) => profitSnapshot(auth.staff));

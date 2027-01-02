import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { decideExpense } from "@/server/services/expenses/expenses";

export const POST = mobileRoute(api.staffExpenseDecline, ({ auth, params, body, meta }) => decideExpense(auth.staff, params.expenseId, { approve: false, reason: body.reason }, meta).then(() => ({ ok: true as const })));

import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { decideExpense } from "@/server/services/expenses/expenses";

export const POST = mobileRoute(api.staffExpenseApprove, ({ auth, params, meta }) => decideExpense(auth.staff, params.expenseId, { approve: true }, meta).then(() => ({ ok: true as const })));

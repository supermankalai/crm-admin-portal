import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { addExpense, listExpenses } from "@/server/services/expenses/expenses";

/** A month's expenses (front desk: only their own), same rules as Money › Expenses on the web. */
export const GET = mobileRoute(api.staffExpenses, ({ auth, query }) => listExpenses(auth.staff, { month: query.month }));

/** Add an expense; the phone sends its bill photo right after (receiptComing). */
export const POST = mobileRoute(api.staffAddExpense, ({ auth, body, meta }) => {
  const { receiptComing, ...input } = body;
  return addExpense(auth.staff, input, { bytes: null, coming: receiptComing === true }, meta);
});

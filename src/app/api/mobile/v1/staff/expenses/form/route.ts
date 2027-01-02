import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { expenseFormOptions } from "@/server/services/expenses/setup";

export const GET = mobileRoute(api.staffExpenseForm, ({ auth }) => expenseFormOptions(auth.staff));

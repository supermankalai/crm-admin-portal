import { api } from "@fitcrm/shared/api/contract";
import { mobileRoute } from "@/server/mobile/route";
import { setExpenseReceipt } from "@/server/services/expenses/expenses";

/** The file type is checked from its bytes (JPEG, PNG, WebP or PDF, max 5 MB). */
export const POST = mobileRoute(api.staffExpenseReceipt, ({ auth, params, file, meta }) => setExpenseReceipt(auth.staff, params.expenseId, file, meta));

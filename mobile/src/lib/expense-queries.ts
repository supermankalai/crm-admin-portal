import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { RequestOf, ResponseOf } from "@fitcrm/shared/api/contract";
import { useSession } from "@/hooks/use-session";
import { gymKey } from "./query";
import { api } from "./session";

/**
 * Expenses in the staff app: the Add expense form, the month's list with approvals, and the owner's
 * profit card. Money and names: memory only (`sensitive`), never in the device cache.
 */

export type ExpenseForm = ResponseOf<"staffExpenseForm">;
export type ExpenseList = ResponseOf<"staffExpenses">;
export type ExpenseRow = ExpenseList["rows"][number];
export type ProfitSnapshot = ResponseOf<"staffProfit">;
export type NewExpense = Omit<RequestOf<"staffAddExpense">["body"], "receiptComing">;

function useSlug() {
  return useSession().gym?.slug ?? "none";
}

export function useExpenseForm() {
  const slug = useSlug();
  return useQuery({ queryKey: gymKey(slug, "staff", "expenses", "form"), queryFn: () => api.call("staffExpenseForm"), meta: { sensitive: true } });
}

export function useExpenses(month?: string) {
  const slug = useSlug();
  return useQuery({ queryKey: gymKey(slug, "staff", "expenses", "list", month ?? "now"), queryFn: () => api.call("staffExpenses", { query: month ? { month } : {} }), meta: { sensitive: true } });
}

/** Owners and managers who can see money; off for everyone else (the server refuses them anyway). */
export function useProfit(enabled: boolean) {
  const slug = useSlug();
  return useQuery({ queryKey: gymKey(slug, "staff", "profit"), queryFn: () => api.call("staffProfit"), enabled, meta: { sensitive: true } });
}

function useAfterExpenseChange() {
  const slug = useSlug();
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: gymKey(slug, "staff", "expenses") });
    void qc.invalidateQueries({ queryKey: gymKey(slug, "staff", "profit") });
  };
}

export type AddExpenseResult = ResponseOf<"staffAddExpense"> & { photoError: unknown };

/**
 * Save the expense, then send the bill photo. The server is told the photo is coming (it can be
 * needed over ₹500); if only the photo fails, the expense is still saved and the error comes back.
 */
export function useAddExpense() {
  const done = useAfterExpenseChange();
  return useMutation({
    mutationFn: async ({ body, photoUri }: { body: NewExpense; photoUri: string | null }): Promise<AddExpenseResult> => {
      const saved = await api.call("staffAddExpense", { body: { ...body, receiptComing: !!photoUri } });
      let photoError: unknown = null;
      if (photoUri) {
        try {
          await api.call("staffExpenseReceipt", { params: { expenseId: saved.expenseId }, file: { uri: photoUri, name: "bill.jpg", type: "image/jpeg" } });
        } catch (e) {
          photoError = e;
        }
      }
      return { ...saved, photoError };
    },
    onSuccess: done,
  });
}

export function useApproveExpense() {
  const done = useAfterExpenseChange();
  return useMutation({ mutationFn: (expenseId: string) => api.call("staffExpenseApprove", { params: { expenseId } }), onSuccess: done });
}

export function useDeclineExpense() {
  const done = useAfterExpenseChange();
  return useMutation({ mutationFn: ({ expenseId, reason }: { expenseId: string; reason: string }) => api.call("staffExpenseDecline", { params: { expenseId }, body: { reason } }), onSuccess: done });
}

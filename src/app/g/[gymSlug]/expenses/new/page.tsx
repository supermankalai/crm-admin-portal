import type { Metadata } from "next";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader } from "@/components/layout/page-header";
import { formatMoney } from "@/domain/money";
import { gymBase } from "@/lib/gym-url";
import { expenseFormOptions } from "@/server/services/expenses/setup";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { ExpenseForm } from "../expense-form";

export const metadata: Metadata = { title: "Add expense" };

export default async function NewExpensePage({ params }: { params: Promise<{ gymSlug: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "expenses.add") || !ctx.access.writable || ctx.supportSessionId) return <AccessDenied what="adding expenses" />;
  const o = await expenseFormOptions(ctx);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Add expense"
        description={o.canManage ? "Anything the gym paid for: rent, salary, the EB bill, a repair." : `Up to ${formatMoney(o.deskLimitMinor, o.currency)} is saved straight away; more than that goes to the owner first.`}
      />
      <ExpenseForm
        gymSlug={ctx.gym.slug}
        base={gymBase(ctx.gym.slug)}
        currency={o.currency}
        today={o.today}
        categories={o.categories}
        vendors={o.vendors}
        locations={o.locations}
        approvalOverMinor={o.canManage ? null : o.deskLimitMinor}
        receiptRequired={o.receiptRequired}
        initial={{ amount: "", spentOn: o.today, categoryId: "", vendor: "", title: "", method: "UPI", paidFrom: "GYM_BANK", locationId: "", gst: "", billNumber: "" }}
      />
    </div>
  );
}

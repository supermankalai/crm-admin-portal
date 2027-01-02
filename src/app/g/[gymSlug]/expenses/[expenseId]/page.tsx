import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/panel";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/domain/dates";
import { EXPENSE_METHOD_LABELS, PAID_FROM_LABELS } from "@/domain/expenses";
import { formatMoney } from "@/domain/money";
import { gymBase } from "@/lib/gym-url";
import { NotFoundError } from "@/server/errors";
import { getExpense } from "@/server/services/expenses/expenses";
import { expenseFormOptions } from "@/server/services/expenses/setup";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { ExpenseForm } from "../expense-form";
import { ExpenseStatusDot, ReceiptLink } from "../expenses-shared";

export const metadata: Metadata = { title: "Expense" };

const rupees = (minor: number | null) => (minor === null ? "" : String(minor / 100));

/** One expense: the form when this user may change it, otherwise what was saved. */
export default async function ExpensePage({ params }: { params: Promise<{ gymSlug: string; expenseId: string }> }) {
  const { gymSlug, expenseId } = await params;
  const ctx = await requireGymAccess(gymSlug);
  if (!hasPermission(ctx, "expenses.add")) return <AccessDenied what="expenses" />;
  let e;
  try {
    e = await getExpense(ctx, expenseId);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }
  const o = await expenseFormOptions(ctx);
  const base = gymBase(ctx.gym.slug);
  const writable = ctx.access.writable && !ctx.supportSessionId;
  const own = e.addedById === ctx.staffId;
  const canEdit = writable && e.status !== "DECLINED" && (o.canManage || (own && e.status === "PENDING"));
  const isOwner = hasPermission(ctx, "expenses.admin");
  const canDelete = writable && (isOwner || (own && e.status === "PENDING"));
  const name = e.title ?? e.category.name;
  const note = e.fromBill ? "Paid against a repeating bill. Changing the amount updates what's left to pay on it." : e.status === "PENDING" ? "Waiting for the owner. It counts once they approve it." : null;

  if (canEdit) {
    // A hidden category stays choosable on the expense that already uses it.
    const categories = o.categories.some((c) => c.id === e.category.id) ? o.categories : [...o.categories, { id: e.category.id, name: e.category.name, countsAs: e.category.countsAs, budgetMinor: null }];
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader title={name} description={note ?? `Added by ${e.addedBy}.`} />
        <ExpenseForm
          gymSlug={ctx.gym.slug}
          base={base}
          currency={o.currency}
          today={o.today}
          categories={categories}
          vendors={o.vendors}
          locations={o.locations}
          approvalOverMinor={o.canManage ? null : o.deskLimitMinor}
          receiptRequired={o.receiptRequired}
          initial={{
            amount: rupees(e.amountMinor),
            spentOn: e.spentOn,
            categoryId: e.category.id,
            vendor: e.vendor?.name ?? "",
            title: e.title ?? "",
            method: e.method,
            paidFrom: e.paidFrom,
            locationId: e.location?.id ?? "",
            gst: rupees(e.gstMinor),
            billNumber: e.billNumber ?? "",
          }}
          existing={{ id: e.id, receipt: e.receipt, canDelete, deleteLabel: isOwner ? "Delete expense" : "Withdraw it" }}
        />
      </div>
    );
  }

  const rows: [string, React.ReactNode][] = [
    ["Amount", formatMoney(e.amountMinor, ctx.gym.currency)],
    ["Date paid", formatDate(e.spentOn)],
    ["Category", e.category.name],
    ["Paid to", e.vendor?.name ?? "—"],
    ["Paid with", EXPENSE_METHOD_LABELS[e.method]],
    ["Money came from", PAID_FROM_LABELS[e.paidFrom]],
    ["GST", e.gstMinor === null ? "—" : formatMoney(e.gstMinor, ctx.gym.currency)],
    ["Bill no.", e.billNumber ?? "—"],
    ["Added by", e.addedBy],
    ["Status", <ExpenseStatusDot key="s" status={e.status} />],
  ];
  if (e.status === "DECLINED" && e.declineReason) rows.push(["Why it was declined", e.declineReason]);
  if (e.receipt) rows.push(["Bill photo", <ReceiptLink key="r" slug={ctx.gym.slug} receipt={e.receipt} />]);

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title={name}
        description={e.status === "DECLINED" ? "Declined: it doesn't count anywhere." : o.canManage ? undefined : "Saved. Only the owner or a manager can change it now."}
        actions={
          <Button asChild variant="outline">
            <Link href={`${base}/expenses`}>Back to expenses</Link>
          </Button>
        }
      />
      <Panel>
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-[12rem_1fr]">
          {rows.map(([k, val]) => (
            <div key={k} className="contents">
              <dt className="text-sm text-muted-foreground">{k}</dt>
              <dd className="text-sm">{val}</dd>
            </div>
          ))}
        </dl>
      </Panel>
    </div>
  );
}

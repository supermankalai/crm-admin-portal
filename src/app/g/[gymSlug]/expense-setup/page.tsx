import type { Metadata } from "next";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/panel";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { budgetLevel, budgetPercent, EXPENSE_METHOD_LABELS, monthName } from "@/domain/expenses";
import { formatMoney } from "@/domain/money";
import { cn } from "@/lib/utils";
import { getExpenseSetup } from "@/server/services/expenses/setup";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { CategoryDialog, HideCategoryButton, RemoveVendorButton, RulesForm, VendorDialog } from "./setup-controls";

export const metadata: Metadata = { title: "Expense setup" };

/** Setup › Expenses (owners): categories and monthly budgets, vendors, and the rules. */
export default async function ExpenseSetupPage({ params }: { params: Promise<{ gymSlug: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "expenses.admin")) return <AccessDenied what="expense setup" />;
  const s = await getExpenseSetup(ctx);
  const slug = ctx.gym.slug;
  const readOnly = !ctx.access.writable || !!ctx.supportSessionId;
  const money = (m: number) => formatMoney(m, s.currency);

  return (
    <>
      <PageHeader title="Expense setup" />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="grid min-w-0 gap-6">
          <Panel title="Categories and budgets" description={`Spent is for ${monthName(s.month)}. Hidden categories stay on past expenses.`} body="flush" action={!readOnly && <CategoryDialog gymSlug={slug} />}>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Category</TableHead>
                    <TableHead>Counts as</TableHead>
                    <TableHead className="text-right">Monthly budget</TableHead>
                    <TableHead className="text-right">Spent</TableHead>
                    <TableHead>
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {s.categories.map((c) => {
                    const pct = budgetPercent(c.spentMinor, c.budgetMinor);
                    const level = budgetLevel(c.spentMinor, c.budgetMinor);
                    return (
                      <TableRow key={c.id} className={c.hidden ? "opacity-55" : undefined}>
                        <TableCell className="font-medium">
                          {c.name}
                          {c.hidden && <span className="ml-2 text-xs font-normal text-muted-foreground">Hidden</span>}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-muted-foreground">{c.countsAs === "BIG_PURCHASE" ? "Big purchase" : "Running cost"}</TableCell>
                        <TableCell className="text-right tabular-nums">{c.budgetMinor ? money(c.budgetMinor) : <span className="text-muted-foreground">—</span>}</TableCell>
                        <TableCell className="text-right whitespace-nowrap tabular-nums">
                          {money(c.spentMinor)}
                          {pct !== null && <span className={cn("ml-1.5 text-xs", level === "reached" ? "text-bad-text" : level === "near" ? "text-warn-text" : "text-muted-foreground")}>{pct}%</span>}
                        </TableCell>
                        <TableCell className="text-right whitespace-nowrap">
                          {!readOnly && (
                            <>
                              <CategoryDialog gymSlug={slug} category={c} />
                              <HideCategoryButton gymSlug={slug} category={c} />
                            </>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </Panel>

          <Panel title="Vendors" description="Who the gym pays. Paid is for this year." body="flush" action={!readOnly && <VendorDialog gymSlug={slug} />}>
            {s.vendors.length === 0 ? (
              <p className="px-5 pb-5 text-sm text-muted-foreground sm:px-6">No vendors yet. They&apos;re added when someone types a new name in &ldquo;Paid to&rdquo;.</p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Vendor</TableHead>
                      <TableHead>Usually</TableHead>
                      <TableHead className="text-right">Paid this year</TableHead>
                      <TableHead>
                        <span className="sr-only">Actions</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {s.vendors.map((v) => (
                      <TableRow key={v.id}>
                        <TableCell>
                          <p className="font-medium">{v.name}</p>
                          <p className="text-xs text-muted-foreground">{[v.phone, v.gstin ? `GSTIN ${v.gstin}` : null, v.note].filter(Boolean).join(", ") || "—"}</p>
                        </TableCell>
                        <TableCell className="text-muted-foreground">{v.usual ? `${v.usual.category}, ${EXPENSE_METHOD_LABELS[v.usual.method]}` : "—"}</TableCell>
                        <TableCell className="text-right tabular-nums">{money(v.paidThisYearMinor)}</TableCell>
                        <TableCell className="text-right whitespace-nowrap">
                          {!readOnly && (
                            <>
                              <VendorDialog gymSlug={slug} vendor={v} />
                              <RemoveVendorButton gymSlug={slug} vendor={v} />
                            </>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </Panel>
        </div>

        <Panel title="Rules" className="self-start">
          <RulesForm gymSlug={slug} rules={s.rules} currency={s.currency} readOnly={readOnly} />
        </Panel>
      </div>
    </>
  );
}

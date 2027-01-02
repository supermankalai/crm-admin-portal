import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { gymBase } from "@/lib/gym-url";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { ExpenseImport } from "./expense-import";

export const metadata: Metadata = { title: "Import expenses" };

export default async function ImportExpensesPage({ params }: { params: Promise<{ gymSlug: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "expenses.admin")) return <AccessDenied what="importing expenses" />;
  if (!ctx.access.writable || ctx.supportSessionId) return <AccessDenied what="importing expenses while the gym is read-only" />;
  const list = `${gymBase(ctx.gym.slug)}/expenses`;
  return (
    <div>
      <PageHeader
        title="Import expenses"
        description="Bring in past expenses from a sheet or your accounting app. Imported expenses are saved straight away."
        actions={
          <Button asChild variant="outline">
            <Link href={list}>
              <ArrowLeft aria-hidden /> Expenses
            </Link>
          </Button>
        }
      />
      <ExpenseImport gymSlug={ctx.gym.slug} listHref={list} />
    </div>
  );
}

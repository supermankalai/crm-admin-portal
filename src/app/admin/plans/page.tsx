import type { Metadata } from "next";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/panel";
import { formatMoney } from "@/domain/money";
import { requirePlatformAdmin } from "@/server/platform/guard";
import { listPlans } from "@/server/platform/services";
import { PlanForm } from "./plan-form";

export const metadata: Metadata = { title: "Plans" };

export default async function AdminPlansPage() {
  const admin = await requirePlatformAdmin();
  const plans = await listPlans(admin.id);
  return (
    <>
      <PageHeader title="Platform plans" description="Limits and feature flags are enforced on the server for every gym on the plan." />
      <div className="grid grid-cols-1 gap-4">
        {plans.map((p) => (
          <Panel
            key={p.id}
            title={
              <>
                {p.name} <span className="ml-1 font-mono text-xs font-normal text-muted-foreground">{p.code}</span>
              </>
            }
            description={`${formatMoney(p.priceMonthlyMinor, p.currency)} per month`}
            className="animate-rise-in"
          >
              <PlanForm
                gymCount={p.gymCount}
                plan={{
                  code: p.code,
                  name: p.name,
                  description: p.description,
                  priceMonthlyMinor: p.priceMonthlyMinor,
                  maxMembers: p.maxMembers,
                  maxStaff: p.maxStaff,
                  maxLocations: p.maxLocations,
                  featureReports: p.featureReports,
                  featureCsvExport: p.featureCsvExport,
                  featureClassBookings: p.featureClassBookings,
                  featureMobileApp: p.featureMobileApp,
                  featureMemberApp: p.featureMemberApp,
                  featureLiveSessions: p.featureLiveSessions,
                  featureBiometricDevices: p.featureBiometricDevices,
                  featureMarketing: p.featureMarketing,
                  featureShop: p.featureShop,
                  featureOnlinePayments: p.featureOnlinePayments,
                  featureStudio: p.featureStudio,
                  isActive: p.isActive,
                }}
              />
          </Panel>
        ))}
      </div>
    </>
  );
}

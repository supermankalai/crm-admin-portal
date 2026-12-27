import { gymBase } from "@/lib/gym-url";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader } from "@/components/layout/page-header";
import { Panel } from "@/components/panel";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { CURRENCIES, formatTaxPercent, minutesToHHMM, timeZones } from "@/lib/validation/settings";
import { planLimitsOf } from "@/server/plan/limits";
import { biometricAvailable, listDevices } from "@/server/services/biometric/devices";
import { getSettings } from "@/server/services/settings";
import { hasPermission, requireGymAccess } from "@/server/tenant";
import { DevicesTab } from "./devices-tab";
import { OnlinePaymentsTab } from "./online-payments-tab";
import { getOnlinePaySettings } from "@/server/services/online-pay/settings";
import { formatDateTime } from "@/domain/dates";
import { BrandingForm, GymProfileForm, LocationDialog, LogoControl, MemberAppSettingsForm, OpeningHoursForm } from "./settings-forms";

export const metadata: Metadata = { title: "Settings" };

const TABS = [
  { key: "general", label: "Gym profile" },
  { key: "hours", label: "Locations & hours" },
  { key: "branding", label: "Branding" },
  { key: "member-app", label: "Member app" },
  { key: "devices", label: "Devices" },
  { key: "online-payments", label: "Online payments" },
] as const;

export default async function SettingsPage({ params, searchParams }: { params: Promise<{ gymSlug: string }>; searchParams: Promise<{ tab?: string }> }) {
  const ctx = await requireGymAccess((await params).gymSlug);
  if (!hasPermission(ctx, "settings.manage")) return <AccessDenied what="gym settings" />;
  const requested = (await searchParams).tab;
  // Attendance devices only on plans that include them.
  const tabs = TABS.filter((t) => (t.key !== "devices" || biometricAvailable(ctx)) && (t.key !== "online-payments" || hasPermission(ctx, "payments.online.manage")));
  const tab = tabs.find((t) => t.key === requested)?.key ?? "general";
  const settings = await getSettings(ctx);
  const base = `${gymBase(ctx.gym.slug)}/settings`;
  const readOnly = !ctx.access.writable || !!ctx.supportSessionId;
  const plan = planLimitsOf(ctx);
  const activeLocations = settings.locations.filter((l) => l.isActive).length;

  return (
    <>
      <PageHeader
        title="Settings"
        description="Your gym's details, opening hours and branding. Every change is recorded in the audit log."
        actions={
          hasPermission(ctx, "billing.manage") && (
            <Button asChild variant="outline">
              <Link href={`${gymBase(ctx.gym.slug)}/billing`}>
                Plan &amp; billing <ArrowRight aria-hidden />
              </Link>
            </Button>
          )
        }
      />
      <Segmented label="Settings sections" active={tab} items={tabs.map((t) => ({ key: t.key, label: t.label, href: `${base}?tab=${t.key}` }))} />
      <div className="mt-5 grid max-w-4xl grid-cols-1 gap-4">
        {tab === "general" && (
          <Panel title="Gym profile" description={<>Shown on invoices and to your staff. The time zone decides what &ldquo;today&rdquo; means for check-ins, classes and reports.</>} className="animate-rise-in">
            <GymProfileForm
                gymSlug={ctx.gym.slug}
                readOnly={readOnly}
                currencyLocked={settings.currencyLocked}
                timeZones={timeZones(settings.gym.timezone)}
                currencies={CURRENCIES.map((c) => ({ ...c }))}
                defaults={{
                  name: settings.gym.name,
                  email: settings.gym.email ?? "",
                  phone: settings.gym.phone ?? "",
                  address: settings.gym.address ?? "",
                  timezone: settings.gym.timezone,
                  currency: settings.gym.currency as (typeof CURRENCIES)[number]["code"],
                  taxRate: formatTaxPercent(settings.gym.taxRateBps),
                }}
              />
          </Panel>
        )}

        {tab === "hours" && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground">
                {activeLocations} of {plan.maxLocations} locations on the {plan.name} plan.
              </p>
              {!readOnly && <LocationDialog gymSlug={ctx.gym.slug} atLimit={activeLocations >= plan.maxLocations} />}
            </div>
            {settings.locations.map((loc) => (
              <Panel
                key={loc.id}
                title={loc.name}
                description={loc.address ?? "No address"}
                action={!readOnly && <LocationDialog gymSlug={ctx.gym.slug} location={{ id: loc.id, name: loc.name, address: loc.address ?? "" }} />}
                className="animate-rise-in"
              >
                  <OpeningHoursForm
                    gymSlug={ctx.gym.slug}
                    locationId={loc.id}
                    locationName={loc.name}
                    readOnly={readOnly}
                    days={Array.from({ length: 7 }, (_, d) => {
                      const h = loc.openingHours.find((x) => x.dayOfWeek === d);
                      return { dayOfWeek: d, isClosed: h?.isClosed ?? false, open: minutesToHHMM(h?.openMinute ?? 360), close: minutesToHHMM(h?.closeMinute ?? 1320) };
                    })}
                  />
              </Panel>
            ))}
          </>
        )}

        {tab === "member-app" && (
          <Panel title="Member app" description={`Rules for members booking classes in the app.${plan.features.memberApp ? "" : " Your plan doesn't include the member app yet."}`} className="animate-rise-in">
              <MemberAppSettingsForm
                gymSlug={ctx.gym.slug}
                readOnly={readOnly}
                defaults={{ memberBookingDaysAhead: settings.gym.memberBookingDaysAhead, memberCancelHours: settings.gym.memberCancelHours }}
              />
          </Panel>
        )}

        {tab === "online-payments" && (
          <OnlinePaymentsTab gymSlug={ctx.gym.slug} readOnly={readOnly} s={await getOnlinePaySettings(ctx)} formatTime={(d) => formatDateTime(d, ctx.gym.timezone)} />
        )}

        {tab === "devices" && <DevicesTab gymSlug={ctx.gym.slug} timeZone={ctx.gym.timezone} readOnly={readOnly} data={await listDevices(ctx)} />}

        {tab === "branding" && (
          <>
            <Panel title="Logo" description="JPEG, PNG or WebP, up to 2 MB. Square images look best." className="animate-rise-in">
                <LogoControl gymSlug={ctx.gym.slug} readOnly={readOnly} logoUrl={settings.gym.logoFileId ? `/api/g/${ctx.gym.slug}/files/${settings.gym.logoFileId}` : null} />
            </Panel>
            <Panel title="Brand colour" description="Used for your gym's mark in the top bar and the gym switcher." className="animate-rise-in">
                <BrandingForm gymSlug={ctx.gym.slug} readOnly={readOnly} brandColor={settings.gym.brandColor} />
            </Panel>
          </>
        )}
      </div>
    </>
  );
}

import { Text } from "@/components/text";
import { useLocalSearchParams, useRouter } from "expo-router";
import { PickBanner } from "@/components/pick-banner";
import { BandAction } from "@/components/band-header";
import { Section } from "@/components/blocks";
import { Screen } from "@/components/screen";
import { StatusChip } from "@/components/status-chip";
import { EmptyState, FormError, ListRow, Skeleton } from "@/components/ui";
import { useOnline } from "@/hooks/use-online";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { useTrainerPlans } from "@/lib/fitness-queries";
import { dayLabel } from "@/lib/format";

const STATUS = { ACTIVE: { label: "Active", tone: "green" }, DRAFT: { label: "Draft", tone: "zinc" }, ARCHIVED: { label: "Archived", tone: "zinc" } } as const;

/** Templates and clients' plans. Templates are copied to a client when given to them. */
export default function PlansTab() {
  const router = useRouter();
  // Quick actions' "Assign a plan" opens the list to pick a template first.
  const picking = useLocalSearchParams<{ pick?: string }>().pick === "assign";
  const online = useOnline();
  const { gym } = useSession();
  const tz = gym?.timezone ?? "UTC";
  const q = useTrainerPlans();
  const plans = q.data?.plans ?? [];
  const templates = plans.filter((p) => !p.member);
  const clientPlans = plans.filter((p) => p.member);

  const list = (title: string, rows: typeof plans, empty: string) => (
    <Section title={title}>
      {rows.length === 0 ? (
        <Text className="p-4 text-base text-muted">{empty}</Text>
      ) : (
        rows.map((p) => (
          <ListRow
            key={p.id}
            title={p.title}
            icon={p.member ? "person" : "copy"}
            subtitle={`${p.member ? `${p.member.name} · ` : ""}${p.dayCount} ${p.dayCount === 1 ? "day" : "days"} · updated ${dayLabel(p.updatedAt, tz)}`}
            right={<StatusChip label={STATUS[p.status].label} tone={STATUS[p.status].tone} />}
            onPress={() => {
              if (!picking || p.member) return router.push({ pathname: "/plans/[planId]", params: { planId: p.id } });
              router.setParams({ pick: undefined });
              router.push({ pathname: "/plans/assign", params: { planId: p.id, title: p.title } });
            }}
          />
        ))
      )}
    </Section>
  );

  return (
    <Screen title="Plans" onRefresh={() => q.refetch()} hero={<BandAction label="New template" icon="add-circle-outline" onPress={() => router.push("/plans/edit")} disabled={!online || !gym?.access.writable} />}>
      {picking ? <PickBanner text="Pick the template to assign" /> : null}
      {q.isPending ? (
        [0, 1].map((i) => <Skeleton key={i} className="h-24 w-full" />)
      ) : q.error && !q.data ? (
        <FormError message={errorMessage(q.error)} />
      ) : plans.length === 0 ? (
        <EmptyState icon="clipboard-outline" title="No plans yet" description="Write a template once and give it to any client, or write a plan from a client's page." />
      ) : (
        <>
          {picking ? list("Templates", templates, "No templates yet. Make one with New template.") : null}
          {list("Clients' plans", clientPlans, "None yet — give a template to a client, or start from their page.")}
          {picking ? null : list("Templates", templates, "No templates yet.")}
        </>
      )}
    </Screen>
  );
}

import { useState } from "react";
import { Text, View } from "react-native";
import { CALL_OUTCOME_LABELS, nextStepText, type FollowUpDay, type FollowUpScope, type NextStep } from "@fitcrm/shared/domain/follow-ups";
import { LeadCard } from "@/components/follow-ups/lead-card";
import { Notice } from "@/components/follow-ups/notice";
import { OutcomeSheet } from "@/components/follow-ups/outcome-sheet";
import { Screen } from "@/components/screen";
import { Card, ChipGroup, EmptyState, FormError, Skeleton } from "@/components/ui";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { useCallReturn, useFollowUps, type CallLead, type DoneLead } from "@/lib/follow-up-queries";

const SCOPES = [
  { value: "mine", label: "Mine" },
  { value: "everyone", label: "Everyone" },
] as const;
const EMPTY_TEXT: Record<FollowUpDay, string> = { overdue: "No overdue follow-ups.", today: "No follow-ups due today.", tomorrow: "No follow-ups due tomorrow." };

type Sheet = { lead: CallLead; from: "call" | "done" };

/**
 * Leads to call: overdue, today or tomorrow, mine or everyone's. Call dials and, when the app
 * comes back, asks how it went; WhatsApp logs the chat and opens it; Done asks what happened.
 */
export default function FollowUpsTab() {
  const { gym } = useSession();
  const tz = gym?.timezone ?? "UTC";
  // Until someone picks, the server's defaults apply (Mine for the front desk; Today, or Overdue when Today is empty).
  const [scope, setScope] = useState<FollowUpScope>();
  const [day, setDay] = useState<FollowUpDay>();
  const q = useFollowUps({ scope, day });
  const data = q.data;
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [notice, setNotice] = useState<{ id: number; text: string } | null>(null);

  // The list's own copy when it has the lead; otherwise the one saved with the call.
  useCallReturn((leadId, saved) => {
    const lead = data?.leads.find((l) => l.id === leadId) ?? saved;
    if (lead) setSheet((open) => open ?? { lead, from: "call" });
  });

  const content = () => {
    if (q.isPending) return [0, 1, 2].map((i) => <Skeleton key={i} className="h-44 w-full" />);
    if (!data) return <FormError message={errorMessage(q.error)} />;
    const now = new Date(q.dataUpdatedAt);
    const { counts, progress } = data;
    const shownScope = scope ?? data.scope;
    const dayOptions = [
      { value: "overdue", label: `Overdue ${counts.overdue}` },
      { value: "today", label: `Today ${counts.today}` },
      { value: "tomorrow", label: `Tomorrow ${counts.tomorrow}` },
    ] as const;
    return (
      <>
        <ChipGroup<FollowUpScope>
          options={SCOPES}
          value={shownScope}
          onChange={(v) => {
            setScope(v);
            setDay((d) => d ?? data.day);
          }}
        />
        <ChipGroup<FollowUpDay>
          options={dayOptions}
          value={day ?? data.day}
          onChange={(v) => {
            setDay(v);
            setScope((s) => s ?? data.scope);
          }}
        />
        {progress.total > 0 ? <Progress done={progress.done} total={progress.total} /> : null}
        {data.leads.length === 0 ? (
          <EmptyState icon="call-outline" title="Nobody to call" description={data.day === "today" && progress.done > 0 ? "All done for today." : EMPTY_TEXT[data.day]} />
        ) : (
          data.leads.map((lead) => <LeadCard key={lead.id} lead={lead} now={now} tz={tz} showUnassigned={shownScope === "mine"} onDone={(l) => setSheet({ lead: l, from: "done" })} />)
        )}
        {data.day === "today" && data.doneToday.length > 0 ? <DoneToday rows={data.doneToday} now={now} tz={tz} /> : null}
      </>
    );
  };

  return (
    <View className="flex-1">
      <Screen title="Follow-ups" onRefresh={() => q.refetch()}>
        {content()}
      </Screen>
      {sheet ? (
        <OutcomeSheet
          key={`${sheet.lead.id}-${sheet.from}`}
          lead={sheet.lead}
          from={sheet.from}
          onClose={() => setSheet(null)}
          onSaved={(text) => setNotice((n) => ({ id: (n?.id ?? 0) + 1, text }))}
        />
      ) : null}
      {notice ? <Notice key={notice.id} text={notice.text} /> : null}
    </View>
  );
}

function Progress({ done, total }: { done: number; total: number }) {
  return (
    <View className="gap-1.5">
      <View className="flex-row justify-between">
        <Text className="text-sm font-medium text-zinc-700 dark:text-zinc-300">{`${done} of ${total} done today`}</Text>
        <Text className="text-sm text-zinc-600 dark:text-zinc-400">{`${total - done} left`}</Text>
      </View>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="h-1.5 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
        <View className="h-full rounded-full bg-green-700" style={{ width: `${Math.round((done / total) * 100)}%` }} />
      </View>
    </View>
  );
}

const nextStepOf = (n: DoneLead["next"]): NextStep | null => (n?.kind === "followUp" ? { kind: "followUp", at: new Date(n.at) } : n);

function DoneToday({ rows, now, tz }: { rows: DoneLead[]; now: Date; tz: string }) {
  return (
    <View className="gap-2">
      <Text accessibilityRole="header" className="text-sm font-bold text-zinc-600 dark:text-zinc-400">
        Done today
      </Text>
      <Card className="gap-2 p-3.5">
        {rows.map((d) => {
          const next = nextStepText(nextStepOf(d.next), now, tz);
          return (
            <Text key={d.id} className="text-sm text-zinc-700 dark:text-zinc-300">
              {[d.name, CALL_OUTCOME_LABELS[d.outcome], next].filter(Boolean).join(" · ")}
            </Text>
          );
        })}
      </Card>
    </View>
  );
}

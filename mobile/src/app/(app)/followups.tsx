import { useState } from "react";
import { View } from "react-native";
import { Text } from "@/components/text";
import { CALL_OUTCOME_LABELS, nextStepText, type FollowUpDay, type FollowUpScope, type NextStep } from "@fitcrm/shared/domain/follow-ups";
import { BandChoice } from "@/components/band-header";
import { LeadCard } from "@/components/follow-ups/lead-card";
import { Notice } from "@/components/follow-ups/notice";
import { OutcomeSheet } from "@/components/follow-ups/outcome-sheet";
import { Screen } from "@/components/screen";
import { Card, EmptyState, FormError, LIFT, Skeleton } from "@/components/ui";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { useCallReturn, useFollowUps, type CallLead, type DoneLead } from "@/lib/follow-up-queries";
import { TOPICS } from "@/lib/palette";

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

  const shownScope = scope ?? data?.scope;
  const scopeChoice = data ? (
    <BandChoice<FollowUpScope>
      label="Whose leads"
      variant="segments"
      options={SCOPES}
      value={scope ?? data.scope}
      onChange={(v) => {
        setScope(v);
        setDay((d) => d ?? data.day);
      }}
    />
  ) : undefined;
  const dayChoice = data ? (
    <BandChoice<FollowUpDay>
      label="Which day"
      options={[
        { value: "overdue", label: `Overdue ${data.counts.overdue}` },
        { value: "today", label: `Today ${data.counts.today}` },
        { value: "tomorrow", label: `Tomorrow ${data.counts.tomorrow}` },
      ]}
      value={day ?? data.day}
      onChange={(v) => {
        setDay(v);
        setScope((s) => s ?? data.scope);
      }}
    />
  ) : undefined;

  const content = () => {
    if (q.isPending) return [0, 1, 2].map((i) => <Skeleton key={i} className="h-44 w-full rounded-[18px]" />);
    if (!data) return <FormError message={errorMessage(q.error)} />;
    const now = new Date(q.dataUpdatedAt);
    const { progress } = data;
    return (
      <>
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
      <Screen title="Follow-ups" onRefresh={() => q.refetch()} overlap right={scopeChoice} hero={dayChoice}>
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
    <View style={LIFT} className="gap-2 rounded-[18px] bg-white px-4 py-3.5">
      <View className="flex-row items-baseline justify-between">
        <Text className="text-[15px] font-bold text-zinc-900">{`${done} of ${total} done today`}</Text>
        <Text style={{ color: "#5B21B6" }} className="text-[13px] font-medium">{`${total - done} left`}</Text>
      </View>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ backgroundColor: TOPICS.followUps.tint }} className="h-2 overflow-hidden rounded-full">
        <View className="h-full rounded-full" style={{ width: `${Math.round((done / total) * 100)}%`, backgroundColor: TOPICS.followUps.solid }} />
      </View>
    </View>
  );
}

const nextStepOf = (n: DoneLead["next"]): NextStep | null => (n?.kind === "followUp" ? { kind: "followUp", at: new Date(n.at) } : n);

function DoneToday({ rows, now, tz }: { rows: DoneLead[]; now: Date; tz: string }) {
  return (
    <View className="gap-2">
      <Text accessibilityRole="header" className="text-[17px] font-bold text-zinc-900">
        Done today
      </Text>
      <Card className="gap-2 p-3.5">
        {rows.map((d) => {
          const next = nextStepText(nextStepOf(d.next), now, tz);
          return (
            <Text key={d.id} className="text-sm text-zinc-700">
              {[d.name, CALL_OUTCOME_LABELS[d.outcome], next].filter(Boolean).join(" · ")}
            </Text>
          );
        })}
      </Card>
    </View>
  );
}

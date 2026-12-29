import { RefreshControl, ScrollView, Share, View } from "react-native";
import { useRouter } from "expo-router";
import { InitialsAvatar, SectionHeading } from "@/components/blocks";
import { StatusChip } from "@/components/status-chip";
import { Text } from "@/components/text";
import { Button, Card, EmptyState, FormError, Skeleton } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { errorMessage } from "@/lib/errors";
import { date } from "@/lib/format";
import { useReferrals, type Referrals } from "@/lib/member-queries";
import { useTheme } from "@/lib/theme";
import type { Tone } from "@/lib/tones";

const STATUS: Record<Referrals["invites"][number]["status"], { label: string; tone: Tone }> = {
  visiting: { label: "Guest pass", tone: "sky" },
  enquired: { label: "Enquired", tone: "violet" },
  joined: { label: "Joined", tone: "green" },
  closed: { label: "Didn't join", tone: "zinc" },
};

/** Bring a friend: guest passes left, the reward, the member's code and link, and who they invited. */
export default function FriendsScreen() {
  const router = useRouter();
  const t = useTheme();
  const { accent } = useBrand();
  const q = useReferrals();
  const r = q.data;

  const share = () => {
    if (!r?.shareUrl) return;
    void Share.share({ message: `Join me at ${r.gymName}! Book a free trial here: ${r.shareUrl}` });
  };

  return (
    <ScrollView className="flex-1 bg-page" contentContainerClassName="gap-4 p-4 pb-10" refreshControl={<RefreshControl tintColor={t.muted} refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}>
      {q.isPending ? (
        <Card className="gap-2">
          <Skeleton className="h-8 w-1/2" />
          <Skeleton />
        </Card>
      ) : !r ? (
        <FormError message={errorMessage(q.error)} />
      ) : !r.enabled ? (
        <EmptyState icon="people-outline" title="Guest passes are off" description={`${r.gymName} hasn't turned on guest passes. Ask at the front desk.`} />
      ) : (
        <>
          <Card className="gap-3" testID="friends-passes">
            <View className="flex-row items-end justify-between gap-3">
              <View className="min-w-0 flex-1 gap-1">
                <Text className="text-sm font-semibold text-muted">Guest passes this month</Text>
                <Text className="text-base text-ink">One free visit for a friend, on a day you choose.</Text>
              </View>
              <View accessible accessibilityLabel={`${r.passesLeft} of ${r.passesPerMonth} left`} className="items-end">
                <Text style={{ color: accent }} className="text-[34px] font-extrabold leading-[38px] tabular-nums">
                  {r.passesLeft}
                </Text>
                <Text className="text-xs text-muted">{`of ${r.passesPerMonth} left`}</Text>
              </View>
            </View>
            {r.blocked ? <Text className="text-sm text-muted">{r.blocked}</Text> : null}
            <Button label="Send a guest pass" icon="ticket-outline" onPress={() => router.push("/more/guest-pass")} disabled={!!r.blocked} />
          </Card>

          <Card className="gap-3">
            <Text className="text-lg font-bold text-ink">
              {r.rewardDays > 0 ? `Refer a friend: get ${r.rewardDays} days free` : "Refer a friend"}
            </Text>
            <Text className="text-base text-muted">
              {r.rewardDays > 0
                ? `When a friend you bring pays for their first plan, ${r.rewardDays} days are added to your plan.`
                : "Share your link. The gym sees who you brought."}
              {r.earnedDays > 0 ? ` You've earned ${r.earnedDays} days so far.` : ""}
            </Text>
            <View className="flex-row items-center justify-between rounded-2xl bg-subtle px-4 py-3">
              <Text className="text-sm text-muted">Your code</Text>
              <Text selectable className="text-lg font-extrabold tracking-[2px] text-ink">
                {r.code}
              </Text>
            </View>
            {r.shareUrl ? <Button label="Share my link" variant="secondary" icon="share-social-outline" onPress={share} /> : <Text className="text-sm text-muted">Your gym&apos;s join page is closed, so there&apos;s no link to share right now.</Text>}
          </Card>

          <SectionHeading title="People you invited" />
          {r.invites.length === 0 ? (
            <Text className="text-base text-muted">No one yet. Guest passes and friends who use your link show here.</Text>
          ) : (
            <Card className="gap-0 p-0">
              {r.invites.map((i, n) => (
                <View key={`${i.name}-${i.createdAt}`} className={`flex-row items-center gap-3 px-4 py-3 ${n ? "border-t border-line" : ""}`}>
                  <InitialsAvatar name={i.name} size={40} />
                  <View className="min-w-0 flex-1 gap-0.5">
                    <Text numberOfLines={1} className="text-[15px] font-semibold text-ink">
                      {i.name}
                    </Text>
                    <Text className="text-[13px] text-muted">
                      {i.status === "joined" && i.rewardDays ? `Joined · ${i.rewardDays} days added to your plan` : i.visitDate ? `Free visit ${date(i.visitDate)}` : `Invited ${date(i.createdAt.slice(0, 10))}`}
                    </Text>
                  </View>
                  <StatusChip label={STATUS[i.status].label} tone={STATUS[i.status].tone} />
                </View>
              ))}
            </Card>
          )}
        </>
      )}
    </ScrollView>
  );
}

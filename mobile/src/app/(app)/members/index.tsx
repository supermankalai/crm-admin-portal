import { useDeferredValue, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, View } from "react-native";
import { Text } from "@/components/text";
import { useLocalSearchParams, useRouter } from "expo-router";
import { BandPill, BandSearch } from "@/components/band-header";
import { FilterChips, InitialsAvatar } from "@/components/blocks";
import { Screen } from "@/components/screen";
import { StatusChip } from "@/components/status-chip";
import { Button, EmptyState, FormError, Skeleton, useCardStyle } from "@/components/ui";
import { useOnline } from "@/hooks/use-online";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { date } from "@/lib/format";
import { can, MEMBER_STATUS } from "@/lib/staff";
import { useStaffMembers, type MemberFilter } from "@/lib/staff-queries";
import { PickBanner } from "@/components/pick-banner";
import { useTheme } from "@/lib/theme";
import type { Tokens } from "@/lib/tokens";

const filtersFor = (t: Tokens): { value: MemberFilter | undefined; label: string; dot?: string }[] => [
  { value: undefined, label: "All" },
  { value: "active", label: "Active", dot: t.good },
  { value: "ending", label: "Ending this week", dot: t.warn },
  { value: "expired", label: "Expired", dot: t.bad },
  { value: "frozen", label: "Frozen", dot: t.muted },
  { value: "none", label: "No plan", dot: t.muted },
];

/** Quick actions open the list to pick a member first: who is paying, or who to sell a plan to. */
const PICK = { pay: "Pick the member who is paying", sell: "Pick who to sell a plan to" } as const;
type Pick = keyof typeof PICK;
const FILTERS: readonly MemberFilter[] = ["active", "ending", "expired", "frozen", "none"];

/** Search and filter members; the list loads more as you scroll. */
export default function MembersTab() {
  const router = useRouter();
  const params = useLocalSearchParams<{ pick?: string; status?: string }>();
  const pick = params.pick && params.pick in PICK ? (params.pick as Pick) : null;
  const online = useOnline();
  const { gym } = useSession();
  const t = useTheme();
  const card = useCardStyle();
  const [text, setText] = useState("");
  const [status, setStatus] = useState<MemberFilter | undefined>(undefined);
  // Quick actions' "Expiring soon" opens the list on a filter, also when the tab is already open:
  // a new link sets the filter once, during render (React's pattern for state that follows a prop).
  const linked = params.status && (FILTERS as readonly string[]).includes(params.status) ? (params.status as MemberFilter) : undefined;
  const [seenLink, setSeenLink] = useState<string | undefined>(undefined);
  if (linked !== seenLink) {
    setSeenLink(linked);
    if (linked) setStatus(linked);
  }
  const q = useDeferredValue(text.trim());
  const list = useStaffMembers({ q, status });
  const items = list.data?.pages.flatMap((p) => p.items) ?? [];
  const total = list.data?.pages[0]?.total;
  const canAdd = can(gym?.permissions, "members.create") && !!gym?.access.writable;

  return (
    <Screen
      title="Members"
      scroll={false}
      padded={false}
      right={total !== undefined ? <BandPill>{total === 1 ? "1 member" : `${total} members`}</BandPill> : undefined}
      hero={<BandSearch label="Search members" value={text} onChangeText={setText} placeholder="Name, phone, email or number" />}
    >
      <View className="gap-3 pb-3 pt-3.5">
        {pick ? (
          <View className="px-4">
            <PickBanner text={PICK[pick]} />
          </View>
        ) : null}
        <FilterChips label="Filter members" options={filtersFor(t)} value={status} onChange={setStatus} />
        {canAdd ? (
          <View className="px-4">
            <Button label="Add member" icon="person-add-outline" onPress={() => router.push("/members/new")} disabled={!online} />
          </View>
        ) : null}
      </View>
      {list.isPending ? (
        <View className="gap-2.5 px-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-[68px] w-full rounded-[18px]" />
          ))}
        </View>
      ) : list.error && !list.data ? (
        <View className="px-4">
          <FormError message={errorMessage(list.error)} />
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(m) => m.id}
          contentContainerClassName="gap-2.5 px-4 pb-10"
          onEndReachedThreshold={0.5}
          onEndReached={() => list.hasNextPage && !list.isFetchingNextPage && list.fetchNextPage()}
          refreshing={list.isRefetching && !list.isFetchingNextPage}
          onRefresh={() => list.refetch()}
          ListEmptyComponent={<EmptyState icon="people-outline" title="No members found" description={q || status ? "Try a different search or filter." : "Add your first member to get started."} />}
          ListFooterComponent={list.isFetchingNextPage ? <ActivityIndicator color={t.muted} className="py-4" /> : null}
          renderItem={({ item: m }) => {
            const s = MEMBER_STATUS[m.status];
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${m.name}, member ${m.memberNumber}, ${s.label}${m.planName ? `, ${m.planName}` : ""}`}
                onPress={() => {
                  if (pick) router.setParams({ pick: undefined });
                  router.push(pick === "sell" ? { pathname: "/members/sell", params: { memberId: m.id } } : { pathname: "/members/[memberId]", params: { memberId: m.id } });
                }}
                style={card}
                className="flex-row items-center gap-3 rounded-[18px] bg-card px-3.5 py-3 active:bg-subtle"
              >
                <InitialsAvatar name={m.name} />
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text numberOfLines={1} className="text-base font-semibold text-ink">
                    {m.name}
                  </Text>
                  <Text numberOfLines={1} className="text-[13px] text-muted">
                    #{m.memberNumber}
                    {m.planName ? ` · ${m.planName}` : ""}
                    {m.endDate ? ` · until ${date(m.endDate)}` : ""}
                  </Text>
                </View>
                <StatusChip label={s.label} tone={s.tone} />
              </Pressable>
            );
          }}
        />
      )}
    </Screen>
  );
}

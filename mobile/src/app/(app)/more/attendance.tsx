import { ActivityIndicator, FlatList, RefreshControl, View } from "react-native";
import { Text } from "@/components/text";
import { BandTail } from "@/components/band-header";
import { IconSquare } from "@/components/blocks";
import { EmptyState, FormError, Skeleton, useCardStyle } from "@/components/ui";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { dateTime } from "@/lib/format";
import { useAttendance } from "@/lib/member-queries";
import { useTheme } from "@/lib/theme";

/** Your check-ins, newest first (loads more as you scroll). */
export default function AttendanceScreen() {
  const { gym } = useSession();
  const tz = gym?.timezone ?? "UTC";
  const q = useAttendance();
  const t = useTheme();
  const card = useCardStyle();
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];

  if (q.isPending)
    return (
      <View className="flex-1 bg-page">
        <BandTail />
        <View className="gap-3 p-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </View>
      </View>
    );

  return (
    <View className="flex-1 bg-page">
      <BandTail />
      <FlatList
        className="flex-1"
        contentContainerClassName="gap-2 p-4 pb-10"
        data={items}
        keyExtractor={(i) => i.id}
        refreshControl={<RefreshControl refreshing={q.isRefetching && !q.isFetchingNextPage} onRefresh={() => void q.refetch()} />}
        onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && void q.fetchNextPage()}
        onEndReachedThreshold={0.5}
        ListHeaderComponent={q.error ? <FormError message={errorMessage(q.error)} /> : null}
        ListEmptyComponent={<EmptyState icon="footsteps-outline" title="No visits yet" description="Your check-ins at the gym will appear here." />}
        ListFooterComponent={q.isFetchingNextPage ? <ActivityIndicator color={t.muted} className="py-4" /> : null}
        renderItem={({ item }) => (
          <View accessible accessibilityLabel={`${item.allowed ? "Checked in" : "Not let in"}, ${dateTime(item.checkedInAt, tz)}, ${item.location}${item.reason ? `, ${item.reason}` : ""}`} style={card} className="flex-row items-center gap-3 rounded-[22px] bg-card p-3">
            <IconSquare icon={item.allowed ? "checkmark" : "close"} tone={item.allowed ? undefined : "red"} size={40} />
            <View className="flex-1">
              <Text className="text-base font-semibold text-ink">{dateTime(item.checkedInAt, tz)}</Text>
              <Text className="text-sm text-muted">
                {item.location}
                {item.reason ? ` · ${item.reason}` : ""}
              </Text>
            </View>
          </View>
        )}
      />
    </View>
  );
}

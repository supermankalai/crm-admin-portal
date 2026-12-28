import { useEffect, useRef } from "react";
import { FlatList, View } from "react-native";
import { Text } from "@/components/text";
import { useLocalSearchParams } from "expo-router";
import { BandTail } from "@/components/band-header";
import { EmptyState, FormError, Skeleton, useCardStyle } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { dateTime } from "@/lib/format";
import { useAnnouncements } from "@/lib/inbox-queries";

/**
 * News from the gym. Members see announcements for members and everyone; staff see all.
 * Opened with `?id=` (from a Home banner or preview), it scrolls to that one and marks it.
 */
export default function AnnouncementsScreen() {
  const { gym } = useSession();
  const { mark } = useBrand();
  const card = useCardStyle();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const tz = gym?.timezone ?? "UTC";
  const q = useAnnouncements();
  const list = useRef<FlatList<NonNullable<typeof q.data>["items"][number]>>(null);
  const index = id && q.data ? q.data.items.findIndex((a) => a.id === id) : -1;

  useEffect(() => {
    if (index <= 0) return;
    const t = setTimeout(() => list.current?.scrollToIndex({ index, animated: true, viewPosition: 0 }), 50);
    return () => clearTimeout(t);
  }, [index]);

  if (q.isPending) {
    return (
      <View className="flex-1 bg-page">
        <BandTail />
        <View className="gap-3 p-4">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-28 w-full" />
          ))}
        </View>
      </View>
    );
  }
  if (!q.data) return <FormError message={errorMessage(q.error)} />;

  return (
    <View className="flex-1 bg-page">
      <BandTail />
      <FlatList
        ref={list}
        onScrollToIndexFailed={(info) => list.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: true })}
        className="flex-1"
        contentContainerClassName="gap-3 p-4 pb-10"
        data={q.data.items}
        keyExtractor={(a) => a.id}
        refreshing={q.isRefetching}
        onRefresh={() => q.refetch()}
        ListEmptyComponent={<EmptyState icon="megaphone-outline" title="No announcements" description={`News from ${gym?.name ?? "your gym"} will appear here.`} />}
        renderItem={({ item: a }) => (
          <View
            accessible
            accessibilityLabel={`${a.title}. ${dateTime(a.publishedAt, tz)}. ${a.body}`}
            accessibilityState={{ selected: a.id === id }}
            style={a.id === id ? { ...card, borderColor: mark, borderWidth: 2 } : card}
            className="gap-1 rounded-[22px] bg-card p-4"
          >
            <Text accessibilityRole="header" className="text-lg font-bold text-ink">
              {a.title}
            </Text>
            <Text className="text-xs font-semibold text-muted">
              {dateTime(a.publishedAt, tz)}
              {gym?.role !== "MEMBER" && a.audience === "STAFF" ? " · Staff only" : ""}
            </Text>
            <Text className="mt-1 text-base text-ink">{a.body}</Text>
          </View>
        )}
      />
    </View>
  );
}

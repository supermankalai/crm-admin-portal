import { Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { Card, Skeleton } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { dayLabel } from "@/lib/format";
import { useAnnouncements } from "@/lib/inbox-queries";
import { openInMore } from "@/nav/more-links";

export function SectionHeader({ title, action, actionLabel, onAction }: { title: string; action: string; actionLabel: string; onAction: () => void }) {
  const { brand } = useBrand();
  return (
    <View className="flex-row items-center justify-between">
      <Text accessibilityRole="header" className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
        {title}
      </Text>
      <Pressable accessibilityRole="button" accessibilityLabel={actionLabel} onPress={onAction} className="min-h-11 justify-center px-2">
        <Text style={{ color: brand }} className="text-base font-semibold">
          {action}
        </Text>
      </Pressable>
    </View>
  );
}

/** The gym's two latest announcements; "See all" opens the full list. */
export function AnnouncementsPreview() {
  const router = useRouter();
  const { gym } = useSession();
  const tz = gym?.timezone ?? "UTC";
  const q = useAnnouncements();
  const items = (q.data?.items ?? []).slice(0, 2);

  return (
    <View className="gap-2">
      <SectionHeader title="Announcements" action="See all" actionLabel="See all announcements" onAction={() => openInMore(router, "/more/announcements")} />
      {q.isPending ? (
        <Skeleton className="h-20 w-full" />
      ) : !q.data ? (
        <Pressable accessibilityRole="button" onPress={() => q.refetch()} className="min-h-11 justify-center">
          <Text className="text-base text-red-700 dark:text-red-400">{errorMessage(q.error)} Tap to try again.</Text>
        </Pressable>
      ) : items.length === 0 ? (
        <Text className="text-base text-zinc-500 dark:text-zinc-400">{`No news from ${gym?.name ?? "your gym"} yet.`}</Text>
      ) : (
        items.map((a) => (
          <Pressable key={a.id} accessibilityRole="button" accessibilityHint="Opens the announcement" onPress={() => openInMore(router, { pathname: "/more/announcements", params: { id: a.id } })}>
            <Card>
              <Text numberOfLines={1} className="text-base font-semibold text-zinc-900 dark:text-zinc-50">
                {a.title}
              </Text>
              <Text className="text-xs text-zinc-500 dark:text-zinc-400">{dayLabel(a.publishedAt, tz)}</Text>
              <Text numberOfLines={2} className="mt-1 text-base text-zinc-700 dark:text-zinc-300">
                {a.body}
              </Text>
            </Card>
          </Pressable>
        ))
      )}
    </View>
  );
}

import { Pressable, View } from "react-native";
import { Text } from "@/components/text";
import { useRouter } from "expo-router";
import { SectionHeading } from "@/components/blocks";
import { Card, Skeleton } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { dayLabel } from "@/lib/format";
import { useAnnouncements } from "@/lib/inbox-queries";
import type { Topic } from "@/lib/palette";
import { openInMore } from "@/nav/more-links";

/** A Home section title with its icon and a link ("See all", "Track"). */
export function SectionHeader({ icon, topic, title, action, actionLabel, onAction }: { icon: "megaphone" | "trending-up"; topic: Topic; title: string; action: string; actionLabel: string; onAction: () => void }) {
  const { brandText } = useBrand();
  return (
    <SectionHeading
      icon={icon}
      topic={topic}
      title={title}
      right={
        <Pressable accessibilityRole="button" accessibilityLabel={actionLabel} onPress={onAction} hitSlop={8} className="min-h-11 justify-center px-1">
          <Text style={{ color: brandText }} className="text-sm font-bold">
            {action}
          </Text>
        </Pressable>
      }
    />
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
    <View className="gap-2.5">
      <SectionHeader icon="megaphone" topic="checkins" title="Announcements" action="See all" actionLabel="See all announcements" onAction={() => openInMore(router, "/more/announcements")} />
      {q.isPending ? (
        <Skeleton className="h-20 w-full rounded-2xl" />
      ) : !q.data ? (
        <Pressable accessibilityRole="button" onPress={() => q.refetch()} className="min-h-11 justify-center">
          <Text className="text-base text-red-700">{errorMessage(q.error)} Tap to try again.</Text>
        </Pressable>
      ) : items.length === 0 ? (
        <Text className="text-base text-zinc-600">{`No news from ${gym?.name ?? "your gym"} yet.`}</Text>
      ) : (
        items.map((a) => (
          <Pressable key={a.id} accessibilityRole="button" accessibilityHint="Opens the announcement" onPress={() => openInMore(router, { pathname: "/more/announcements", params: { id: a.id } })}>
            <Card className="border-l-4 border-sky-500">
              <Text numberOfLines={1} className="text-base font-bold text-zinc-900">
                {a.title}
              </Text>
              <Text className="text-xs font-medium text-sky-800">{dayLabel(a.publishedAt, tz)}</Text>
              <Text numberOfLines={2} className="mt-1 text-base text-zinc-700">
                {a.body}
              </Text>
            </Card>
          </Pressable>
        ))
      )}
    </View>
  );
}

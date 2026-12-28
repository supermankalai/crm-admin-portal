import { Pressable, View } from "react-native";
import { Text } from "@/components/text";
import { useRouter } from "expo-router";
import { Section, SectionHeading } from "@/components/blocks";
import { Skeleton } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { dayLabel } from "@/lib/format";
import { useAnnouncements } from "@/lib/inbox-queries";
import { openInMore } from "@/nav/more-links";

/** A link at the right of a Home section title ("See all", "Track"), in the gym's text colour. */
export function HeaderLink({ action, actionLabel, onAction }: { action: string; actionLabel: string; onAction: () => void }) {
  const { accent } = useBrand();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={actionLabel} onPress={onAction} hitSlop={8} className="min-h-11 justify-center px-1">
      <Text style={{ color: accent }} className="text-sm font-bold">
        {action}
      </Text>
    </Pressable>
  );
}

/** A Home section title with a link ("See all", "Track"). */
export function SectionHeader({ title, ...link }: { title: string; action: string; actionLabel: string; onAction: () => void }) {
  return <SectionHeading title={title} right={<HeaderLink {...link} />} />;
}

/** The gym's two latest announcements; "See all" opens the full list. */
export function AnnouncementsPreview() {
  const router = useRouter();
  const { gym } = useSession();
  const tz = gym?.timezone ?? "UTC";
  const q = useAnnouncements();
  const items = (q.data?.items ?? []).slice(0, 2);

  return (
    <Section title="Announcements" right={<HeaderLink action="See all" actionLabel="See all announcements" onAction={() => openInMore(router, "/more/announcements")} />}>
      {q.isPending ? (
        <View className="p-4">
          <Skeleton className="h-14 w-full" />
        </View>
      ) : !q.data ? (
        <Pressable accessibilityRole="button" onPress={() => q.refetch()} className="min-h-11 justify-center p-4">
          <Text className="text-base text-bad">{errorMessage(q.error)} Tap to try again.</Text>
        </Pressable>
      ) : items.length === 0 ? (
        <Text className="p-4 text-base text-muted">{`No news from ${gym?.name ?? "your gym"} yet.`}</Text>
      ) : (
        items.map((a) => (
          <Pressable key={a.id} accessibilityRole="button" accessibilityHint="Opens the announcement" onPress={() => openInMore(router, { pathname: "/more/announcements", params: { id: a.id } })} className="gap-0.5 p-4 active:bg-subtle">
            <Text numberOfLines={1} className="text-base font-semibold text-ink">
              {a.title}
            </Text>
            <Text className="text-xs font-medium text-muted">{dayLabel(a.publishedAt, tz)}</Text>
            <Text numberOfLines={2} className="mt-1 text-[15px] text-muted">
              {a.body}
            </Text>
          </Pressable>
        ))
      )}
    </Section>
  );
}

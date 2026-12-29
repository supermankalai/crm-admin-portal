import { useState, type ReactNode } from "react";
import { RefreshControl, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useBrand } from "@/hooks/use-brand";
import { useOnline } from "@/hooks/use-online";
import { useSession } from "@/hooks/use-session";
import { Banner } from "./ui";
import { useTheme } from "@/lib/theme";
import { BandHeader } from "./band-header";
import { NeuSurface } from "./neu";

/**
 * Standard tab screen on the page colour: the header (gym, title, optional controls), offline /
 * read-only banners, then the content with pull-to-refresh. The header scrolls away with the
 * content. Offline, the last known data stays on screen with a clear banner.
 */
export function Screen({
  title,
  children,
  onRefresh,
  scroll = true,
  header,
  padded = true,
  right,
  hero,
  kicker,
  avatar,
  neu = false,
}: {
  title: string;
  children: ReactNode;
  onRefresh?: () => Promise<unknown>;
  scroll?: boolean;
  /** Replaces the standard band (the member Home has its own top bar). */
  header?: ReactNode;
  /** Without scrolling: false when the content brings its own padding. */
  padded?: boolean;
  /** Round buttons in the header, right of the gym name. */
  right?: ReactNode;
  /** Controls or numbers in the header, under the title. */
  hero?: ReactNode;
  /** A short line above the title (the date). */
  kicker?: string;
  /** Replaces the gym monogram in the header (the member's own picture on Home). */
  avatar?: ReactNode;
  /** A Home screen: cards and header buttons raised, wells pressed in (see components/neu). */
  neu?: boolean;
}) {
  const online = useOnline();
  const { gym, offline } = useSession();
  const { fill } = useBrand();
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [refreshing, setRefreshing] = useState(false);
  const isMember = gym?.role === "MEMBER";
  const readOnly = gym && !gym.access.writable;
  const band = header ? null : <BandHeader title={title} right={right} hero={hero} kicker={kicker} avatar={avatar} />;

  const body = scroll ? (
    <ScrollView
      contentContainerClassName="pb-10"
      refreshControl={
        onRefresh ? (
          <RefreshControl
            tintColor={t.muted}
            colors={[fill]}
            progressBackgroundColor={t.card}
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              try {
                await onRefresh();
              } finally {
                setRefreshing(false);
              }
            }}
          />
        ) : undefined
      }
    >
      {band}
      <View className="gap-4 px-4 pt-4">
        {children}
      </View>
    </ScrollView>
  ) : (
    <>
      {band}
      <View className={padded ? "flex-1 p-4" : "flex-1"}>{children}</View>
    </>
  );

  const page = (
    <View className="flex-1 bg-page">
      {header ?? <View style={{ height: insets.top }} />}
      {!online || offline ? (
        <Banner tone="warning" icon="cloud-offline-outline">
          You&apos;re offline. Showing the last saved data — bookings and payments need a connection.
        </Banner>
      ) : null}
      {readOnly ? (
        isMember ? (
          <Banner tone="info" icon="information-circle-outline">
            {gym.name}&apos;s app is paused for now. Your membership details are still here — please contact the gym for anything else.
          </Banner>
        ) : (
          <Banner tone="danger" icon="lock-closed-outline">
            Read-only: this gym&apos;s subscription {gym.access.reason === "suspended" ? "is suspended" : "has ended"}. You can view data but not make changes.
          </Banner>
        )
      ) : null}
      {body}
    </View>
  );
  return neu ? <NeuSurface>{page}</NeuSurface> : page;
}

import { useState, type ReactNode } from "react";
import { RefreshControl, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useBrand } from "@/hooks/use-brand";
import { useOnline } from "@/hooks/use-online";
import { useSession } from "@/hooks/use-session";
import { Banner } from "./ui";
import { BandHeader, OVERLAP } from "./band-header";

/**
 * Standard tab screen: the gym-coloured band (gym, title, optional controls), offline / read-only
 * banners, then the content with pull-to-refresh. The band scrolls away with the content; the
 * status bar area stays in the gym colour. Offline, the last known data stays on screen with a
 * clear banner.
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
  overlap = false,
}: {
  title: string;
  children: ReactNode;
  onRefresh?: () => Promise<unknown>;
  scroll?: boolean;
  /** Replaces the standard band (the member Home has its own top bar). */
  header?: ReactNode;
  /** Without scrolling: false when the content brings its own padding. */
  padded?: boolean;
  /** A button on the band, right of the gym name. */
  right?: ReactNode;
  /** Controls or numbers on the band, under the title. */
  hero?: ReactNode;
  /** The first card pulls up over the bottom of the band. */
  overlap?: boolean;
}) {
  const online = useOnline();
  const { gym, offline } = useSession();
  const { brand } = useBrand();
  const insets = useSafeAreaInsets();
  const [refreshing, setRefreshing] = useState(false);
  const isMember = gym?.role === "MEMBER";
  const readOnly = gym && !gym.access.writable;
  const band = header ? null : <BandHeader title={title} right={right} hero={hero} overlap={overlap} />;

  const body = scroll ? (
    <ScrollView
      contentContainerClassName="pb-10"
      refreshControl={
        onRefresh ? (
          <RefreshControl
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
      <View className={`gap-4 px-4 ${overlap ? "" : "pt-4"}`} style={overlap ? { marginTop: -OVERLAP } : undefined}>
        {children}
      </View>
    </ScrollView>
  ) : (
    <>
      {band}
      <View className={padded ? "flex-1 p-4" : "flex-1"}>{children}</View>
    </>
  );

  return (
    <View className="flex-1 bg-zinc-100">
      {header ?? <View style={{ height: insets.top, backgroundColor: brand }} />}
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
}

import { useState } from "react";
import { Alert, ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import { useLocalSearchParams, useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { BandTail, BandText, OVERLAP } from "@/components/band-header";
import { IconSquare, SectionHeading } from "@/components/blocks";
import { JoinLiveButton } from "@/components/live-join";
import { StatusChip } from "@/components/status-chip";
import { Banner, Button, Card, EmptyState, FormError, ListRow } from "@/components/ui";
import { useOnline } from "@/hooks/use-online";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { dateTime, dayLabel, time } from "@/lib/format";
import { useBookClass, useCancelBooking, useMemberClasses } from "@/lib/member-queries";
import { classBadge, spotsText } from "@/lib/classes";
import { bookingText } from "@/lib/staff";
import { useStaffClass } from "@/lib/staff-queries";
import { useMarkAttendance } from "@/lib/fitness-queries";
import { tabsFor } from "@/nav/tabs";

/** The class's name and time on the band, over a stack screen. */
function ClassBand({ name, when }: { name: string; when: string }) {
  return (
    <BandTail overlap>
      <View className="gap-1">
        <BandText header className="text-2xl font-bold">
          {name}
        </BandText>
        <BandText faint className="text-[15px]">
          {when}
        </BandText>
      </View>
    </BandTail>
  );
}

function Fact({ icon, children }: { icon: keyof typeof Ionicons.glyphMap; children: React.ReactNode }) {
  return (
    <View className="flex-row items-center gap-2">
      <Ionicons name={icon} size={16} color="#71717a" />
      <Text className="flex-1 text-base text-zinc-700">{children}</Text>
    </View>
  );
}

const BOOKING_STATUS: Record<string, { label: string; tone: "green" | "amber" | "red" | "zinc" | "sky" }> = {
  BOOKED: { label: "Booked", tone: "sky" },
  ATTENDED: { label: "Attended", tone: "green" },
  NO_SHOW: { label: "No-show", tone: "red" },
  WAITLISTED: { label: "Waitlist", tone: "amber" },
  CANCELLED: { label: "Cancelled", tone: "zinc" },
};

export default function ClassDetail() {
  const { gym } = useSession();
  return gym?.role === "MEMBER" ? <MemberClassDetail /> : <StaffClassDetail />;
}

/** Staff: one class with its booking list and waitlist. */
function StaffClassDetail() {
  const { sessionId } = useLocalSearchParams<{ sessionId: string }>();
  const router = useRouter();
  const { gym } = useSession();
  const tz = gym?.timezone ?? "UTC";
  const q = useStaffClass(sessionId);
  const canOpenMembers = tabsFor(gym?.role).includes("members");
  const online = useOnline();
  const attendance = useMarkAttendance(sessionId);
  const c = q.data;
  if (!c) return <EmptyState icon="calendar-outline" title={q.isPending ? "Loading…" : "Class not found"} description={q.error ? errorMessage(q.error) : undefined} />;
  const booked = c.bookings.filter((b) => b.status !== "WAITLISTED" && b.status !== "CANCELLED");
  const waiting = c.bookings.filter((b) => b.status === "WAITLISTED").sort((a, b) => (a.waitlistPosition ?? 0) - (b.waitlistPosition ?? 0));
  const markable = c.canMarkAttendance && online && !!gym?.access.writable;
  const row = (b: (typeof c.bookings)[number], statusTestId: string) => {
    const st = BOOKING_STATUS[b.status] ?? { label: b.status, tone: "zinc" as const };
    const chip = (
      <View testID={statusTestId}>
        <StatusChip label={b.status === "WAITLISTED" && b.waitlistPosition ? `Waitlist #${b.waitlistPosition}` : st.label} tone={st.tone} />
      </View>
    );
    const confirmed = ["BOOKED", "ATTENDED", "NO_SHOW"].includes(b.status);
    return (
      <View key={b.bookingId}>
        <ListRow
          icon="person"
          topic="members"
          title={b.name}
          subtitle={`#${b.memberNumber}`}
          right={chip}
          onPress={canOpenMembers ? () => router.push({ pathname: "/members/[memberId]", params: { memberId: b.memberId } }) : undefined}
        />
        {markable && confirmed ? (
          <View className="flex-row gap-2 px-4 pb-3">
            <View className="flex-1">
              <Button label="Attended" variant={b.status === "ATTENDED" ? "primary" : "soft"} icon="checkmark-outline" onPress={() => attendance.mutate({ bookingId: b.bookingId, attended: true })} disabled={attendance.isPending} accessibilityHint={`Marks ${b.name} as attended`} />
            </View>
            <View className="flex-1">
              <Button label="No-show" variant={b.status === "NO_SHOW" ? "danger" : "soft"} icon="close-outline" onPress={() => attendance.mutate({ bookingId: b.bookingId, attended: false })} disabled={attendance.isPending} accessibilityHint={`Marks ${b.name} as a no-show`} />
            </View>
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <ScrollView className="flex-1 bg-zinc-100" contentContainerClassName="pb-10">
      <ClassBand name={c.className} when={`${dayLabel(c.startsAt, tz)} · ${time(c.startsAt, tz)}–${time(c.endsAt, tz)}`} />
      <View className="gap-4 px-4" style={{ marginTop: -OVERLAP }}>
        <Card lifted className="gap-2.5">
          <View className="flex-row items-center gap-3">
            <IconSquare icon="people" background={c.classColor} size={40} />
            <Text className="flex-1 text-base font-bold text-zinc-900">{bookingText(c)}</Text>
            {c.status === "CANCELLED" ? <StatusChip label="Cancelled" tone="zinc" /> : null}
          </View>
          <Fact icon="person-outline">{c.trainer}</Fact>
          <Fact icon="location-outline">{c.room === "Online" ? "Online" : `${c.room}, ${c.location}`}</Fact>
          {c.canMarkAttendance ? <Text className="text-sm text-zinc-500">Mark who came — open from 30 minutes before the class until a day after.</Text> : null}
        </Card>
        <FormError message={attendance.error ? errorMessage(attendance.error) : null} />
        <SectionHeading icon="checkmark-circle" topic="checkins" title={`Booked (${booked.length})`} />
        <View className="overflow-hidden rounded-2xl bg-white">
          {booked.length ? booked.map((b, i) => row(b, `booking-status-${i}`)) : <Text className="p-4 text-base text-zinc-500">No bookings yet.</Text>}
        </View>
        {waiting.length ? (
          <>
            <SectionHeading icon="time" topic="expiring" title={`Waitlist (${waiting.length})`} />
            <View className="overflow-hidden rounded-2xl bg-white">{waiting.map((b, i) => row(b, `waitlist-status-${i}`))}</View>
          </>
        ) : null}
      </View>
    </ScrollView>
  );
}

/** Member: one class with details, your status, and Book / Join waitlist / Cancel, all confirmed by the server. */
function MemberClassDetail() {
  const { sessionId } = useLocalSearchParams<{ sessionId: string }>();
  const { gym } = useSession();
  const tz = gym?.timezone ?? "UTC";
  const online = useOnline();
  const q = useMemberClasses();
  const book = useBookClass();
  const cancel = useCancelBooking();
  const [result, setResult] = useState<string | null>(null);
  // When the screen opened (reading the clock during render isn't allowed by the React Compiler).
  const [openedAt] = useState(() => Date.now());
  const c = q.data?.classes.find((x) => x.id === sessionId);

  if (!c) return <EmptyState icon="calendar-outline" title={q.isPending ? "Loading…" : "Class not found"} description={q.isPending ? undefined : "It may have moved outside the booking window."} />;
  const badge = classBadge(c);
  const full = c.spotsLeft === 0;
  const busy = book.isPending || cancel.isPending;
  const error = book.error ?? cancel.error;

  const doBook = () => {
    setResult(null);
    book.mutate(c.id, {
      onSuccess: (r) => setResult(r.status === "BOOKED" ? "You're booked. See you there!" : `The class is full — you're number ${r.waitlistPosition} on the waitlist. We'll move you in if a spot opens.`),
    });
  };
  const doCancel = () => {
    const leaving = c.my?.status === "WAITLISTED";
    Alert.alert(leaving ? "Leave the waitlist?" : "Cancel your booking?", leaving ? undefined : "Your spot goes to the next person on the waitlist.", [
      { text: "Keep it", style: "cancel" },
      {
        text: leaving ? "Leave waitlist" : "Cancel booking",
        style: "destructive",
        onPress: () => {
          setResult(null);
          cancel.mutate(c.my!.bookingId, { onSuccess: (r) => setResult(leaving ? "You've left the waitlist." : r.creditReturned ? "Booking cancelled. Your class credit is back." : "Booking cancelled.") });
        },
      },
    ]);
  };

  return (
    <ScrollView className="flex-1 bg-zinc-100" contentContainerClassName="pb-10">
      <ClassBand name={c.className} when={`${dayLabel(c.startsAt, tz)} · ${time(c.startsAt, tz)}–${time(c.endsAt, tz)}`} />
      <View className="gap-4 px-4" style={{ marginTop: -OVERLAP }}>
        <Card lifted className="gap-2.5">
          <View className="flex-row items-center gap-3">
            <IconSquare icon="people" background={c.classColor} size={40} />
            <Text className="flex-1 text-base font-bold text-zinc-900">
              {spotsText(c)}
              {c.waitlisted ? ` · ${c.waitlisted} on the waitlist` : ""}
            </Text>
            {badge ? <StatusChip label={badge.label} tone={badge.tone} /> : null}
          </View>
          <Fact icon="person-outline">With {c.trainer}</Fact>
          <Fact icon={c.deliveryMode === "ONLINE" ? "videocam-outline" : "location-outline"}>
            {c.deliveryMode === "ONLINE" ? "Online (live video in the app)" : c.deliveryMode === "HYBRID" ? `${c.room}, ${c.location} · or join online` : `${c.room}, ${c.location}`}
          </Fact>
          {c.description ? <Text className="mt-1 text-base text-zinc-600">{c.description}</Text> : null}
        </Card>

        {c.status === "CANCELLED" ? (
          <View className="overflow-hidden rounded-2xl">
            <Banner tone="info" icon="close-circle-outline">
              This class was cancelled by the gym.
            </Banner>
          </View>
        ) : null}
        {result ? (
          <View accessibilityRole="alert" className="rounded-2xl bg-emerald-100 p-4">
            <Text className="text-base font-medium text-emerald-900">{result}</Text>
          </View>
        ) : null}
        <FormError message={error ? errorMessage(error) : null} />
        {!online ? <FormError message="You're offline. Booking and cancelling need a connection." /> : null}

        {c.status === "SCHEDULED" && (c.my?.status === "BOOKED" || c.my?.status === "ATTENDED") ? (
          <JoinLiveButton link={{ kind: "class", sessionId: c.id }} mode={c.deliveryMode} startsAt={c.startsAt} endsAt={c.endsAt} timeZone={tz} label="Join the online class" />
        ) : null}
        {c.canBook ? <Button label={full ? "Join the waitlist" : "Book this class"} icon={full ? "time-outline" : "checkmark-circle-outline"} onPress={doBook} loading={book.isPending} disabled={!online || busy} /> : null}
        {c.my && c.canCancel ? <Button label={c.my.status === "WAITLISTED" ? "Leave the waitlist" : "Cancel booking"} variant="danger" onPress={doCancel} loading={cancel.isPending} disabled={!online || busy} /> : null}
        {c.my?.status === "BOOKED" && !c.canCancel && new Date(c.startsAt).getTime() > openedAt ? (
          <Text className="text-center text-sm text-zinc-500">Cancellation closed at {dateTime(c.cancelDeadline, tz)}. Please contact the gym if you can&apos;t make it.</Text>
        ) : null}
      </View>
    </ScrollView>
  );
}

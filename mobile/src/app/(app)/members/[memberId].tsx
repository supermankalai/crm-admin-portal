import { useState } from "react";
import { Alert, Linking, ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import { useLocalSearchParams, useRouter } from "expo-router";
import { diffDays } from "@fitcrm/shared/domain/dates";
import { BandPill, BandTail, BandText } from "@/components/band-header";
import { InitialsAvatar, Section, Stat, StatStrip } from "@/components/blocks";
import { StatusChip } from "@/components/status-chip";
import { Button, EmptyState, FormError, ListRow, Skeleton } from "@/components/ui";
import { useOnline } from "@/hooks/use-online";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { date, dateTime, localDay, money } from "@/lib/format";
import { membershipLabel } from "@/lib/plan-change";
import { MEMBER_STATUS } from "@/lib/staff";
import { useInviteToApp, useStaffMember } from "@/lib/staff-queries";

/** A member at a glance: status, memberships, open invoices, payments and visits, plus actions. */
export default function MemberProfile() {
  const { memberId } = useLocalSearchParams<{ memberId: string }>();
  const router = useRouter();
  const online = useOnline();
  const { gym } = useSession();
  const tz = gym?.timezone ?? "UTC";
  const q = useStaffMember(memberId);
  const invite = useInviteToApp(memberId);
  const [inviteResult, setInviteResult] = useState<string | null>(null);

  if (q.isPending) {
    return (
      <View className="flex-1 bg-page">
        <BandTail>
          <View className="h-20" />
        </BandTail>
        <View className="gap-3 p-4">
          <Skeleton className="h-20 w-full rounded-[22px]" />
          <Skeleton className="h-40 w-full rounded-[22px]" />
        </View>
      </View>
    );
  }
  if (!q.data) return <EmptyState icon="person-outline" title="Couldn't load this member" description={errorMessage(q.error)} />;
  const p = q.data;
  const s = MEMBER_STATUS[p.status];
  const current = p.memberships.find((m) => m.state === "active");
  // Extend the current membership, or else a frozen or upcoming one.
  const extendable = current?.canExtend ? current : p.memberships.find((m) => m.canExtend);
  const frozen = !current && p.memberships.some((m) => m.state === "frozen");
  const daysLeft = current ? Math.max(0, diffDays(localDay(new Date().toISOString(), tz), current.endDate)) : null;
  const planStat = frozen
    ? { value: "Frozen", label: "plan paused" }
    : daysLeft === null
      ? { value: "–", label: "no active plan" }
      : { value: daysLeft === 1 ? "1 day" : `${daysLeft} days`, label: "plan left" };

  const sendInvite = (channel: "EMAIL" | "SMS" | "CODE") => {
    setInviteResult(null);
    invite.mutate(channel, {
      onSuccess: (r) => setInviteResult(r.code ? `Invite code: ${r.code}\nAsk the member to enter it in the app under “I have an invite”. It works once.` : `Invite sent to ${r.sentTo ?? "the member"}.`),
    });
  };
  const chooseInvite = () => {
    const options = [
      ...(p.member.email ? [{ text: "Email a link", onPress: () => sendInvite("EMAIL") }] : []),
      ...(p.member.phone ? [{ text: "Text a link", onPress: () => sendInvite("SMS") }] : []),
      { text: "Show a code", onPress: () => sendInvite("CODE") },
      { text: "Cancel", style: "cancel" as const },
    ];
    Alert.alert("Invite to the member app", "They'll set up their own login.", options);
  };

  return (
    <ScrollView className="flex-1 bg-page" contentContainerClassName="pb-10">
      <BandTail>
        <View className="flex-row items-center gap-3.5">
          <InitialsAvatar name={p.member.name} size={68} />
          <View className="min-w-0 flex-1 gap-1">
            <BandText header className="text-2xl font-extrabold">
              {p.member.name}
            </BandText>
            <BandText faint className="text-sm">
              #{p.member.memberNumber} · joined {date(p.member.joinedAt.slice(0, 10))}
            </BandText>
            <View className="mt-1 flex-row flex-wrap gap-1.5">
              <StatusChip label={s.label} tone={s.tone} />
              {p.appAccount ? <BandPill>{p.appAccount.status === "ACTIVE" ? "Uses the member app" : "Member app access turned off"}</BandPill> : null}
            </View>
          </View>
        </View>
      </BandTail>

      <View className="mt-3 gap-4 px-4">
        <StatStrip>
          <Stat value={String(p.visits.last30Days)} label="visits, 30 days" />
          <Stat value={String(p.visits.total)} label="visits in total" divider />
          <Stat value={planStat.value} label={planStat.label} />
        </StatStrip>

        <View className="gap-2">
          {p.can.sellMembership ? <Button label={p.status === "none" ? "Sell a membership" : "Renew / sell membership"} icon="card-outline" onPress={() => router.push({ pathname: "/members/sell", params: { memberId } })} disabled={!online} /> : null}
          {(current && (current.canUpgrade || current.canTransfer)) || extendable ? (
            <View className="flex-row gap-2">
              {extendable ? (
                <View className="flex-1">
                  <Button label="Extend" variant="secondary" icon="calendar-outline" onPress={() => router.push({ pathname: "/members/extend", params: { membershipId: extendable.id, memberId } })} disabled={!online} />
                </View>
              ) : null}
              {current?.canUpgrade ? (
                <View className="flex-1">
                  <Button label="Upgrade" variant="secondary" icon="trending-up-outline" onPress={() => router.push({ pathname: "/members/upgrade", params: { membershipId: current.id, memberId } })} disabled={!online} />
                </View>
              ) : null}
              {current?.canTransfer ? (
                <View className="flex-1">
                  <Button label="Transfer" variant="secondary" icon="swap-horizontal-outline" onPress={() => router.push({ pathname: "/members/transfer", params: { membershipId: current.id, memberId } })} disabled={!online} />
                </View>
              ) : null}
            </View>
          ) : null}
          {p.can.inviteToApp ? <Button label="Invite to the member app" variant="secondary" icon="phone-portrait-outline" onPress={chooseInvite} loading={invite.isPending} disabled={!online} /> : null}
          <FormError message={invite.error ? errorMessage(invite.error) : null} />
          {inviteResult ? (
            <View accessibilityRole="alert" className="rounded-2xl bg-good-soft p-4">
              <Text selectable className="text-base text-ink">
                {inviteResult}
              </Text>
            </View>
          ) : null}
        </View>

        {p.openInvoices && p.openInvoices.length ? (
          <Section title="Open invoices">
            {p.openInvoices.map((i) => (
              <ListRow
                key={i.id}
                title={`${i.number} · ${money(i.totalMinor - i.amountPaidMinor, p.currency)} due`}
                subtitle={`${i.overdue ? "Overdue since" : "Due"} ${date(i.dueDate)}`}
                right={i.overdue ? <StatusChip label="Overdue" tone="red" /> : undefined}
                onPress={p.can.recordPayment ? () => router.push({ pathname: "/members/pay", params: { memberId, invoiceId: i.id, number: i.number, due: String(i.totalMinor - i.amountPaidMinor), currency: p.currency } }) : undefined}
                accessibilityHint={p.can.recordPayment ? "Record a payment" : undefined}
              />
            ))}
          </Section>
        ) : null}

        <Section title="Memberships">
          {p.memberships.length === 0 ? (
            <Text className="p-4 text-base text-muted">No memberships yet.</Text>
          ) : (
            p.memberships.map((m) => {
              const st = membershipLabel(m);
              return (
                <ListRow
                  key={m.id}
                  title={m.planName}
                  subtitle={`${date(m.startDate)} – ${date(m.endDate)}${m.classCreditsRemaining !== null ? ` · ${m.classCreditsRemaining} credits left` : ""}`}
                  right={<StatusChip label={st.label} tone={st.tone} />}
                />
              );
            })
          )}
        </Section>

        <Section title="Contact">
          {p.member.phone ? <ListRow icon="call-outline" title={p.member.phone} onPress={() => Linking.openURL(`tel:${p.member.phone}`)} accessibilityHint="Calls the member" /> : null}
          {p.member.email ? <ListRow icon="mail-outline" title={p.member.email} onPress={() => Linking.openURL(`mailto:${p.member.email}`)} accessibilityHint="Writes an email" /> : null}
          {p.member.address ? <ListRow icon="home-outline" title={p.member.address} /> : null}
          {p.member.emergencyContact ? (
            <ListRow
              icon="medkit-outline"
              title={`Emergency: ${p.member.emergencyContact.name}${p.member.emergencyContact.relation ? ` (${p.member.emergencyContact.relation})` : ""}`}
              subtitle={p.member.emergencyContact.phone ?? undefined}
              onPress={p.member.emergencyContact.phone ? () => Linking.openURL(`tel:${p.member.emergencyContact!.phone}`) : undefined}
            />
          ) : null}
          {!p.member.phone && !p.member.email && !p.member.address && !p.member.emergencyContact ? <Text className="p-4 text-base text-muted">No contact details.</Text> : null}
        </Section>

        {p.payments ? (
          <Section title="Recent payments">
            {p.payments.length === 0 ? (
              <Text className="p-4 text-base text-muted">No payments yet.</Text>
            ) : (
              p.payments.map((x) => (
                <ListRow
                  key={x.id}
                  title={money(x.amountMinor, p.currency)}
                  subtitle={`${dateTime(x.receivedAt, tz)} · ${x.method.toLowerCase()}${x.invoiceNumber ? ` · ${x.invoiceNumber}` : ""}`}
                  right={x.refundedMinor ? <StatusChip label={x.refundedMinor >= x.amountMinor ? "Refunded" : "Part refunded"} tone="zinc" /> : undefined}
                />
              ))
            )}
          </Section>
        ) : null}

        <Section title="Recent visits">
          {p.recentCheckIns.length === 0 ? (
            <Text className="p-4 text-base text-muted">No visits yet.</Text>
          ) : (
            p.recentCheckIns.map((c) => <ListRow key={c.id} title={dateTime(c.checkedInAt, tz)} subtitle={c.location} right={<StatusChip label={c.allowed ? "Allowed" : "Denied"} tone={c.allowed ? "green" : "red"} />} />)
          )}
        </Section>
      </View>
    </ScrollView>
  );
}

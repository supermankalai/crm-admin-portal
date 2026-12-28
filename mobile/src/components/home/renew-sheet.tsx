import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Linking, Modal, Pressable, View } from "react-native";
import { Text } from "@/components/text";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as WebBrowser from "expo-web-browser";
import { formatStartDay } from "@fitcrm/shared/domain/online-pay";
import { Button, FormError } from "@/components/ui";
import { useBrand } from "@/hooks/use-brand";
import { useSession } from "@/hooks/use-session";
import { errorMessage } from "@/lib/errors";
import { wholeMoney } from "@/lib/format";
import { withAlpha } from "@/lib/palette";
import { fetchPurchase, useOnlinePlans, useRefreshAfterPurchase, useStartPurchase } from "@/lib/member-queries";

/** Where the payment page sends the browser back to (the app's scheme). */
const RETURN_URL = "fitcrm://pay-return";
const POLL_EVERY_MS = 2_000;
const POLL_FOR_MS = 20_000;

type PayState = { kind: "choose" } | { kind: "checking" } | { kind: "paid"; message: string } | { kind: "unfinished" } | { kind: "waiting" };

/**
 * Renew or join a plan. When the gym sells plans online (docs/ONLINE_PAYMENTS.md) the member picks
 * one and pays on the gym's Razorpay page in the browser; otherwise, or on request, it shows how to
 * renew at the front desk (the gym's phone and address).
 */
export function RenewSheet({ open, hasPlan, onClose }: { open: boolean; hasPlan: boolean; onClose: () => void }) {
  const { gym } = useSession();
  const online = useOnlinePlans(open);
  const [atDesk, setAtDesk] = useState(false);
  const available = !!online.data?.available && !atDesk;
  const close = () => {
    setAtDesk(false);
    onClose();
  };

  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={close}>
      <Pressable accessibilityLabel="Close" onPress={close} className="flex-1 bg-zinc-900/55" />
      <View className="gap-3 rounded-t-[28px] bg-white p-5 pb-10">
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" className="-mt-2 mb-1 h-1 w-10 self-center rounded-full bg-zinc-300" />
        <Text accessibilityRole="header" className="text-[21px] font-bold text-zinc-900">
          {hasPlan ? "Renew your plan" : "Join a plan"}
        </Text>
        {online.isPending && open ? (
          <ActivityIndicator accessibilityLabel="Loading" className="py-6" />
        ) : available && online.data ? (
          <OnlinePay data={online.data} onDesk={() => setAtDesk(true)} onClose={close} />
        ) : (
          <DeskView hasPlan={hasPlan} gymName={gym?.name ?? "your gym"} phone={gym?.phone ?? null} address={gym?.address ?? null} />
        )}
        <Button label="Close" variant="ghost" onPress={close} />
      </View>
    </Modal>
  );
}

function DeskView({ hasPlan, gymName, phone, address }: { hasPlan: boolean; gymName: string; phone: string | null; address: string | null }) {
  return (
    <>
      <Text className="text-base text-zinc-600">{hasPlan ? `Renew at the front desk of ${gymName} to keep training.` : `Ask at the front desk of ${gymName} to choose a plan.`}</Text>
      {phone ? (
        <Pressable accessibilityRole="link" accessibilityHint="Calls the gym" onPress={() => void Linking.openURL(`tel:${phone.replace(/[^\d+]/g, "")}`)} className="min-h-11 flex-row items-center gap-3">
          <Ionicons name="call-outline" size={20} color="#71717a" />
          <Text className="text-base font-medium text-zinc-900">{phone}</Text>
        </Pressable>
      ) : null}
      {address ? (
        <View className="flex-row items-start gap-3">
          <Ionicons name="location-outline" size={20} color="#71717a" />
          <Text className="flex-1 text-base text-zinc-700">{address}</Text>
        </View>
      ) : null}
    </>
  );
}

type OnlinePlans = NonNullable<ReturnType<typeof useOnlinePlans>["data"]>;

function OnlinePay({ data, onDesk, onClose }: { data: OnlinePlans; onDesk: () => void; onClose: () => void }) {
  const [planId, setPlanId] = useState(data.plans[0]?.id ?? "");
  const [state, setState] = useState<PayState>({ kind: "choose" });
  const start = useStartPurchase();
  const refresh = useRefreshAfterPurchase();
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const plan = data.plans.find((p) => p.id === planId) ?? data.plans[0];
  const { brand, brandText } = useBrand();

  const pay = async () => {
    if (!plan) return;
    start.reset();
    let purchaseId: string;
    try {
      const r = await start.mutateAsync(plan.id);
      purchaseId = r.purchaseId;
      await WebBrowser.openAuthSessionAsync(r.payUrl, RETURN_URL);
    } catch {
      return; // the mutation's error is shown below
    }
    // Whether the browser returned or was closed, ask the server (which asks Razorpay).
    if (!alive.current) return;
    setState({ kind: "checking" });
    const until = Date.now() + POLL_FOR_MS;
    for (;;) {
      const p = await fetchPurchase(purchaseId).catch(() => null);
      if (!alive.current) return;
      if (p?.status === "PAID") {
        setState({ kind: "paid", message: p.message ?? "Paid." });
        void refresh();
        return;
      }
      if (p?.status === "FAILED" || p?.status === "EXPIRED") return setState({ kind: "unfinished" });
      if (Date.now() >= until) return setState({ kind: "waiting" });
      await new Promise((resolve) => setTimeout(resolve, POLL_EVERY_MS));
    }
  };

  if (state.kind === "checking") {
    return (
      <View className="items-center gap-3 py-6" accessibilityLiveRegion="polite">
        <ActivityIndicator />
        <Text className="text-base text-zinc-700">Checking your payment…</Text>
      </View>
    );
  }
  if (state.kind === "paid" || state.kind === "waiting") {
    return (
      <View className="gap-3 py-2" accessibilityLiveRegion="polite">
        <View className="flex-row items-start gap-3">
          <Ionicons name={state.kind === "paid" ? "checkmark-circle" : "time-outline"} size={24} color={state.kind === "paid" ? "#16a34a" : "#71717a"} />
          <Text className="flex-1 text-base font-medium text-zinc-900">{state.kind === "paid" ? state.message : "We'll let you know when it's confirmed"}</Text>
        </View>
        <Button label="Done" onPress={onClose} />
      </View>
    );
  }

  return (
    <>
      {state.kind === "unfinished" ? <FormError message="Payment not finished" /> : null}
      {start.error ? <FormError message={errorMessage(start.error)} /> : null}
      <View accessibilityRole="radiogroup" className="gap-2">
        {data.plans.map((p) => {
          const checked = p.id === plan?.id;
          const label = `${p.name} · ${wholeMoney(p.totalMinor, p.currency)} · starts ${formatStartDay(p.startDate)}`;
          return (
            <Pressable
              key={p.id}
              accessibilityRole="radio"
              accessibilityLabel={label}
              accessibilityState={{ checked }}
              onPress={() => setPlanId(p.id)}
              style={checked ? { borderColor: brand, backgroundColor: withAlpha(brand, 0.08) } : undefined}
              className={`min-h-14 flex-row items-center gap-3 rounded-2xl border-2 px-3 py-2.5 ${checked ? "" : "border-zinc-200 bg-white"}`}
            >
              <View className="flex-1">
                <Text className="text-base font-bold text-zinc-900">
                  {p.name}
                  {p.current ? <Text className="text-sm font-normal text-zinc-500"> · your plan</Text> : null}
                </Text>
                <Text className="text-sm text-zinc-600">
                  {wholeMoney(p.totalMinor, p.currency)} · starts {formatStartDay(p.startDate)}
                </Text>
              </View>
              <Ionicons name={checked ? "checkmark-circle" : "ellipse-outline"} size={24} color={checked ? brandText : "#d4d4d8"} />
            </Pressable>
          );
        })}
      </View>
      {data.testMode ? <Text className="text-sm text-amber-700">Test mode: no real money is taken</Text> : null}
      {plan ? <Button label={state.kind === "unfinished" ? "Try again" : `Pay ${wholeMoney(plan.totalMinor, plan.currency)}`} loading={start.isPending} onPress={() => void pay()} /> : null}
      <Text className="text-xs text-zinc-500">UPI, cards and netbanking, paid to your gym through Razorpay.</Text>
      <Button label="Pay at the desk instead" variant="ghost" onPress={onDesk} />
    </>
  );
}

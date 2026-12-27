"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Fingerprint } from "lucide-react";
import { toast } from "sonner";
import { ENROLL_SCREEN_SECONDS, type EnrollState } from "@/domain/biometric";
import { liveEnrollment } from "@/domain/member-header";
import { cn } from "@/lib/utils";
import { enrollmentStatusAction, startEnrollmentAction } from "./biometric-actions";

/** An enroll request as the member page shows it. */
export type Enrollment = { commandId: string; state: EnrollState; secondsLeft: number | null; message: string };
type Live = Enrollment & { base?: string | null };
type DeviceRef = { deviceId: string; name: string; enrollment: Enrollment | null };

export const settling = (e: Pick<Enrollment, "state"> | null | undefined) => e?.state === "sending" || e?.state === "waiting";

/** Status checks that can fail in a row (about 10 seconds) before the page stops asking. */
const MAX_FAILED_CHECKS = 5;
const LOST_TOUCH = "Couldn't reach the server to check the device. Reload the page to see if the fingerprint was added.";

type Store = {
  latest: Record<string, Live>;
  start: (device: DeviceRef) => Promise<string | null>;
};

const Ctx = createContext<Store | null>(null);

/**
 * Watches the member's enroll requests for the whole page: one status check every 2 seconds per
 * waiting request, one toast when it's done, then the page refreshes. The Fingerprint card and the
 * header both read from here, so they always show the same thing.
 */
export function EnrollmentWatch({
  gymSlug,
  memberId,
  firstName,
  canPoll,
  devices,
  children,
}: {
  gymSlug: string;
  memberId: string;
  firstName: string;
  /** Only staff who can enroll may ask how an enroll is going. */
  canPoll: boolean;
  devices: DeviceRef[];
  children: ReactNode;
}) {
  const router = useRouter();
  const [latest, setLatest] = useState<Record<string, Live>>({});
  // One check chain per device: a newer request on the same device replaces the older chain.
  const chains = useRef(new Map<string, { commandId: string; timer: ReturnType<typeof setTimeout> }>());

  useEffect(() => {
    const all = chains.current;
    return () => {
      for (const c of all.values()) clearTimeout(c.timer);
      all.clear();
    };
  }, []);

  const watch = useCallback(
    (device: { deviceId: string; name: string }, commandId: string) => {
      if (!canPoll) return;
      const current = chains.current.get(device.deviceId);
      if (current?.commandId === commandId) return;
      if (current) clearTimeout(current.timer);
      const show = (view: Enrollment) =>
        setLatest((m) => {
          const mine = m[device.deviceId];
          if (mine && mine.commandId !== commandId) return m;
          return { ...m, [device.deviceId]: mine ? { ...view, base: mine.base } : view };
        });
      // Stops asking with a message instead of a ring that never moves.
      const giveUp = (message: string) => {
        chains.current.delete(device.deviceId);
        toast.error(message);
        show({ commandId, state: "failed", secondsLeft: null, message });
      };
      const later = () => chains.current.set(device.deviceId, { commandId, timer: setTimeout(check, 2000) });
      let failures = 0;
      const check = async () => {
        let r: Awaited<ReturnType<typeof enrollmentStatusAction>> | null = null;
        try {
          r = await enrollmentStatusAction(gymSlug, { commandId });
        } catch {
          // A dropped request (Wi-Fi, or the app was just updated): ask again shortly.
        }
        if (chains.current.get(device.deviceId)?.commandId !== commandId) return;
        if (!r) return void (++failures < MAX_FAILED_CHECKS ? later() : giveUp(LOST_TOUCH));
        failures = 0;
        if (!r.ok) return giveUp(r.error);
        show({ commandId, ...r.data });
        if (settling(r.data)) return void later();
        chains.current.delete(device.deviceId);
        if (r.data.state === "done") toast.success(`Fingerprint added on ${device.name}.`);
        router.refresh();
      };
      later();
    },
    [canPoll, gymSlug, router]
  );

  // Requests the page found waiting (loaded mid-enroll, or started elsewhere) are watched too.
  useEffect(() => {
    for (const d of devices) if (d.enrollment && settling(d.enrollment)) watch(d, d.enrollment.commandId);
  }, [devices, watch]);

  const start = useCallback(
    async (device: DeviceRef) => {
      const r = await startEnrollmentAction(gymSlug, { memberId, deviceId: device.deviceId });
      if (!r.ok) {
        toast.error(r.error);
        return null;
      }
      const sent: Live = { commandId: r.data.commandId, state: "sending", secondsLeft: ENROLL_SCREEN_SECONDS, message: "Sending to the device…", base: device.enrollment?.commandId ?? null };
      setLatest((m) => ({ ...m, [device.deviceId]: sent }));
      watch(device, sent.commandId);
      if (r.data.blocked) toast.info(`${firstName} is kept out at the door, so the device adds them to its blocked group. The gate opens once their membership is active.`);
      return sent.commandId;
    },
    [gymSlug, memberId, firstName, watch]
  );

  const store = useMemo(() => ({ latest, start }), [latest, start]);
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

/** The enroll to show for one device: the live one, or the page's. */
export function useEnrollment(device: DeviceRef): Enrollment | null {
  const store = useContext(Ctx);
  return liveEnrollment(store?.latest[device.deviceId], device.enrollment);
}

/** The devices with their live enrolls in place of the page's. */
export function useLiveDevices<D extends DeviceRef>(devices: D[]): D[] {
  const store = useContext(Ctx);
  return useMemo(() => devices.map((d) => ({ ...d, enrollment: liveEnrollment(store?.latest[d.deviceId], d.enrollment) })), [devices, store]);
}

/** Starts enrolling on a device: the new request's id, or null when it couldn't (the error is already shown). */
export function useStartEnrollment(): (device: DeviceRef) => Promise<string | null> {
  const store = useContext(Ctx);
  return store?.start ?? noStore;
}

const noStore = async () => {
  toast.error("Something went wrong. Reload the page and try again.");
  return null;
};

/** Seconds left on the device's enroll screen, counting down once the device has the request. */
export function useSecondsLeft(seconds: number, sending: boolean): number {
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    if (sending) return;
    const t = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [sending]);
  return left;
}

/** A ring that empties over the device's enroll screen; spins while the request is on its way. */
export function Countdown({ seconds, sending, size = "sm" }: { seconds: number; sending: boolean; size?: "sm" | "lg" }) {
  const left = useSecondsLeft(seconds, sending);
  const lg = size === "lg";
  const box = lg ? 120 : 44;
  const stroke = lg ? 8 : 3;
  const r = box / 2 - stroke - 1;
  const c = 2 * Math.PI * r;
  const offset = sending ? c * 0.72 : c * (1 - Math.min(1, left / ENROLL_SCREEN_SECONDS));
  return (
    <span className={cn("relative grid shrink-0 place-items-center", lg ? "size-30" : "size-11")}>
      <svg viewBox={`0 0 ${box} ${box}`} className={cn("absolute inset-0 -rotate-90", sending && "animate-spin motion-reduce:animate-none")} aria-hidden>
        <circle cx={box / 2} cy={box / 2} r={r} fill="none" strokeWidth={stroke} className="stroke-muted" />
        <circle
          cx={box / 2}
          cy={box / 2}
          r={r}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          className="stroke-primary transition-[stroke-dashoffset] duration-1000 ease-linear motion-reduce:transition-none"
        />
      </svg>
      {sending ? (
        <Fingerprint className={cn("text-primary", lg ? "size-8" : "size-4")} aria-hidden />
      ) : lg ? (
        <span className="grid justify-items-center leading-none">
          <span className="text-3xl font-semibold tabular-nums">{left}</span>
          <span className="mt-1 text-xs text-muted-foreground">seconds left</span>
        </span>
      ) : (
        <span className="text-xs font-semibold tabular-nums">{left}s</span>
      )}
    </span>
  );
}

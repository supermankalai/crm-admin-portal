import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { RequestOf, ResponseOf } from "@fitcrm/shared/api/contract";
import type { FollowUpDay, FollowUpScope } from "@fitcrm/shared/domain/follow-ups";
import { useSession } from "@/hooks/use-session";
import { gymKey } from "./query";
import { api } from "./session";

/**
 * Leads to call today. Names and phone numbers are personal, so the list is `sensitive` (memory
 * only). Saving an outcome refreshes everything under the staff key: the list and the Dashboard card.
 */

export type FollowUps = ResponseOf<"staffFollowUps">;
export type FollowUpLead = FollowUps["leads"][number];
export type DoneLead = FollowUps["doneToday"][number];
export type OutcomeBody = RequestOf<"staffLeadOutcome">["body"];
/** What the after-call sheet needs to know about a lead. */
export type CallLead = Pick<FollowUpLead, "id" | "name" | "firstName" | "stage" | "dueAt" | "dated">;

function useGymSlug() {
  return useSession().gym?.slug ?? "none";
}

export function useFollowUps(q: { scope?: FollowUpScope; day?: FollowUpDay }) {
  const slug = useGymSlug();
  return useQuery({
    queryKey: gymKey(slug, "staff", "followups", q),
    queryFn: () => api.call("staffFollowUps", { query: q }),
    placeholderData: keepPreviousData,
    meta: { sensitive: true },
  });
}

export function useRecordOutcome() {
  const slug = useGymSlug();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { leadId: string; body: OutcomeBody }) => api.call("staffLeadOutcome", { params: { leadId: v.leadId }, body: v.body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: gymKey(slug, "staff") }),
  });
}

/** Logs the chat on the lead (it becomes their last contact) and returns the wa.me link to open. */
export function useLeadWhatsapp() {
  const slug = useGymSlug();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (leadId: string) => api.call("staffLeadWhatsapp", { params: { leadId } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: gymKey(slug, "staff", "followups") }),
  });
}

/**
 * The call in progress. Tapping Call leaves the app for the dialler; when the app comes back we
 * ask how it went. Memory only: if the app was closed meanwhile, nothing pops up (the lead is
 * still on the list), and after two hours the call is too old to ask about.
 */
export const CALL_RETURN_WINDOW_MS = 2 * 60 * 60 * 1000;

let pendingCall: { leadId: string; lead: CallLead | null; at: number } | null = null;

/**
 * Remembers the call. `lead` is a copy for the sheet, for when the list is showing another day
 * (the Dashboard card dials an overdue lead while the list opens on Today).
 */
export function markCallStarted(leadId: string, now = Date.now(), lead: CallLead | null = null): void {
  pendingCall = { leadId, lead, at: now };
}

function takeReturned(now: number) {
  const call = pendingCall;
  pendingCall = null;
  return call && now - call.at <= CALL_RETURN_WINDOW_MS ? call : null;
}

/** The lead whose call just ended, once; null when there is none or it is too old. */
export function takeReturnedCall(now = Date.now()): string | null {
  return takeReturned(now)?.leadId ?? null;
}

/** Calls `onReturn` with the lead (and its copy, if any) when the app comes back to the front after a call. */
export function useCallReturn(onReturn: (leadId: string, lead: CallLead | null) => void) {
  const latest = useRef(onReturn);
  useEffect(() => {
    latest.current = onReturn;
  }, [onReturn]);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (status) => {
      if (status !== "active") return;
      const call = takeReturned(Date.now());
      if (call) latest.current(call.leadId, call.lead);
    });
    return () => sub.remove();
  }, []);
}

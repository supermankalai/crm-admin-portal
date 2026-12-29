import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "@/hooks/use-session";
import { trainerQuickData, type QuickData } from "@/nav/quick-actions";
import { gymKey } from "./query";
import { api } from "./session";
import { can } from "./staff";

/**
 * What Quick actions show beyond the gym: waiting counts, a member's days left, a trainer's next
 * class and online PT. Fetched only while the sheet is open, under the same keys as the screens that
 * show them, so an already loaded Dashboard, Home or Schedule answers at once.
 */
export function useQuickData(open: boolean): QuickData & { hasPlan: boolean } {
  const { gym } = useSession();
  const slug = gym?.slug ?? "none";
  const role = gym?.role;
  const member = role === "MEMBER";
  const desk = role === "OWNER" || role === "MANAGER" || role === "FRONT_DESK";
  const trainer = role === "TRAINER";
  // The clock is read when the sheet opens (not while rendering), so "next class" is as of then.
  const [openedAt, setOpenedAt] = useState(0);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setOpenedAt(new Date().getTime());
  }
  const summary = useQuery({ queryKey: gymKey(slug, "home-summary"), queryFn: () => api.call("memberHomeSummary"), enabled: member });
  const dashboard = useQuery({ queryKey: gymKey(slug, "staff", "dashboard"), queryFn: () => api.call("staffDashboard"), enabled: open && desk, meta: { sensitive: true } });
  const alerts = useQuery({ queryKey: gymKey(slug, "staff", "alerts"), queryFn: () => api.call("staffAlerts"), enabled: open && desk && can(gym?.permissions, "members.edit"), meta: { sensitive: true } });
  const schedule = useQuery({ queryKey: gymKey(slug, "trainer", "schedule"), queryFn: () => api.call("trainerSchedule", { query: {} }), enabled: open && trainer, meta: { sensitive: true } });

  return {
    hasPlan: !!summary.data && summary.data.state !== "none",
    daysLeft: summary.data?.daysLeft ?? null,
    followUpsToCall: dashboard.data?.followUps?.toCall,
    freezeRequests: alerts.data?.freezeRequests?.length,
    ...(trainer && schedule.data ? trainerQuickData(schedule.data.items, openedAt, gym?.timezone ?? "UTC") : {}),
  };
}

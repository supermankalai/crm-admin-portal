import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { RequestOf, ResponseOf } from "@fitcrm/shared/api/contract";
import { useSession } from "@/hooks/use-session";
import { gymKey } from "./query";
import { api } from "./session";

/**
 * Staff app data (front desk, owner, manager). Anything with member names, contact details or
 * money is `sensitive`: memory only, never written to the device's cache. Class timetables are
 * cached for offline viewing.
 */

export type StaffMemberRow = ResponseOf<"staffMembers">["items"][number];
export type StaffMemberProfile = ResponseOf<"staffMember">;
export type StaffClass = ResponseOf<"staffClasses">["classes"][number];
export type MemberStatus = StaffMemberRow["status"];

function useGymSlug() {
  return useSession().gym?.slug ?? "none";
}

export function useStaffDashboard() {
  const slug = useGymSlug();
  return useQuery({ queryKey: gymKey(slug, "staff", "dashboard"), queryFn: () => api.call("staffDashboard"), meta: { sensitive: true } });
}

export function useStaffAlerts() {
  const slug = useGymSlug();
  return useQuery({ queryKey: gymKey(slug, "staff", "alerts"), queryFn: () => api.call("staffAlerts"), meta: { sensitive: true } });
}

/** A Members list filter: a status, or "ending" (plan ends within 7 days). */
export type MemberFilter = MemberStatus | "ending";

export function useStaffMembers(filters: { q: string; status?: MemberFilter }) {
  const slug = useGymSlug();
  return useInfiniteQuery({
    queryKey: gymKey(slug, "staff", "members", filters),
    queryFn: ({ pageParam }) => api.call("staffMembers", { query: { q: filters.q || undefined, status: filters.status, cursor: pageParam } }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
    meta: { sensitive: true },
  });
}

export function useStaffMember(memberId: string) {
  const slug = useGymSlug();
  return useQuery({ queryKey: gymKey(slug, "staff", "member", memberId), queryFn: () => api.call("staffMember", { params: { memberId } }), meta: { sensitive: true } });
}

/** After a sale, payment or new member: refresh the lists and figures that show it. */
function useAfterMoneyChange() {
  const slug = useGymSlug();
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: gymKey(slug, "staff") });
}

/** Add enquiry (Quick actions). The new lead shows on Follow-ups and the Dashboard card. */
export function useCreateLead() {
  const client = useQueryClient();
  const slug = useGymSlug();
  return useMutation({
    mutationFn: (body: RequestOf<"staffLeadCreate">["body"]) => api.call("staffLeadCreate", { body }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: gymKey(slug, "staff", "followups") });
      void client.invalidateQueries({ queryKey: gymKey(slug, "staff", "dashboard") });
    },
  });
}

export function useCreateMember() {
  const done = useAfterMoneyChange();
  return useMutation({ mutationFn: (body: RequestOf<"staffCreateMember">["body"]) => api.call("staffCreateMember", { body }), onSuccess: done });
}

/** With a member: also whether they're a new member or renewing (which offers they can get). */
export function useStaffPlans(memberId?: string) {
  const slug = useGymSlug();
  return useQuery({ queryKey: gymKey(slug, "staff", "plans", memberId ?? ""), queryFn: () => api.call("staffPlans", { query: memberId ? { memberId } : {} }) });
}

export function useSellMembership() {
  const done = useAfterMoneyChange();
  return useMutation({ mutationFn: (body: RequestOf<"staffSellMembership">["body"]) => api.call("staffSellMembership", { body }), onSuccess: done });
}

export function useRecordPayment() {
  const done = useAfterMoneyChange();
  return useMutation({ mutationFn: (body: RequestOf<"staffRecordPayment">["body"]) => api.call("staffRecordPayment", { body }), onSuccess: done });
}

export type DuesView = "all" | "overdue" | "soon";
export type StaffDues = ResponseOf<"staffDues">;

/** Pending payments: who owes money, overdue first. */
export type StaffCheckIns = ResponseOf<"staffCheckIns">;
export type DoorResult = "all" | "in" | "out";

/** One day of the door log, 30 check-ins a page (more load as the list scrolls). */
export function useStaffCheckIns(date: string | undefined, result: DoorResult) {
  const slug = useGymSlug();
  return useInfiniteQuery({
    queryKey: gymKey(slug, "staff", "check-ins", date ?? "today", result),
    queryFn: ({ pageParam }) => api.call("staffCheckIns", { query: { date, result: result === "all" ? undefined : result, cursor: pageParam } }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
    meta: { sensitive: true },
  });
}

export function useStaffDues(view: DuesView) {
  const slug = useGymSlug();
  return useQuery({
    queryKey: gymKey(slug, "staff", "dues", view),
    queryFn: () => api.call("staffDues", { query: { view } }),
    placeholderData: keepPreviousData,
    meta: { sensitive: true },
  });
}

export type UpgradeOptions = ResponseOf<"staffUpgradeOptions">;
export type TransferOptions = ResponseOf<"staffTransferOptions">;

export function useUpgradeOptions(membershipId: string) {
  const slug = useGymSlug();
  return useQuery({ queryKey: gymKey(slug, "staff", "upgrade", membershipId), queryFn: () => api.call("staffUpgradeOptions", { params: { membershipId } }), meta: { sensitive: true } });
}

export type ExtendOptions = ResponseOf<"staffExtendOptions">;

export function useExtendOptions(membershipId: string) {
  const slug = useGymSlug();
  return useQuery({ queryKey: gymKey(slug, "staff", "extend", membershipId), queryFn: () => api.call("staffExtendOptions", { params: { membershipId } }), meta: { sensitive: true } });
}

export function useExtend() {
  const done = useAfterMoneyChange();
  return useMutation({ mutationFn: (body: RequestOf<"staffExtend">["body"]) => api.call("staffExtend", { body }), onSuccess: done });
}

export function useUpgrade() {
  const done = useAfterMoneyChange();
  return useMutation({ mutationFn: (body: RequestOf<"staffUpgrade">["body"]) => api.call("staffUpgrade", { body }), onSuccess: done });
}

export function useTransferOptions(membershipId: string) {
  const slug = useGymSlug();
  return useQuery({ queryKey: gymKey(slug, "staff", "transfer", membershipId), queryFn: () => api.call("staffTransferOptions", { params: { membershipId } }), meta: { sensitive: true } });
}

export function useTransfer() {
  const done = useAfterMoneyChange();
  return useMutation({ mutationFn: (body: RequestOf<"staffTransfer">["body"]) => api.call("staffTransfer", { body }), onSuccess: done });
}

export function useInviteToApp(memberId: string) {
  const done = useAfterMoneyChange();
  return useMutation({
    mutationFn: (channel: "EMAIL" | "SMS" | "CODE") => api.call("createMemberInvite", { params: { memberId }, body: { channel } }),
    onSuccess: done,
  });
}

export function useStaffClasses() {
  const slug = useGymSlug();
  return useQuery({ queryKey: gymKey(slug, "staff", "classes"), queryFn: () => api.call("staffClasses", { query: {} }) });
}

export function useStaffClass(sessionId: string) {
  const slug = useGymSlug();
  return useQuery({ queryKey: gymKey(slug, "staff", "class", sessionId), queryFn: () => api.call("staffClass", { params: { sessionId } }), meta: { sensitive: true } });
}

// ── Gym shop ──

export type StaffShopOrder = ResponseOf<"staffShopOrders">["orders"][number];
export type StaffShopProduct = ResponseOf<"staffShopProducts">["products"][number];
export type ShopOrderTab = "PLACED" | "READY" | "COLLECTED";

export function useStaffShopOrders(status: ShopOrderTab, q: string) {
  const slug = useGymSlug();
  const query = q.trim() ? { page: 1, q: q.trim() } : { page: 1, status };
  return useQuery({
    queryKey: gymKey(slug, "staff", "shop", "orders", query),
    queryFn: () => api.call("staffShopOrders", { query }),
    placeholderData: keepPreviousData,
    meta: { sensitive: true },
  });
}

function useShopInvalidate() {
  const slug = useGymSlug();
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: gymKey(slug, "staff", "shop") });
}

export function useShopOrderAction() {
  const invalidate = useShopInvalidate();
  return useMutation({
    mutationFn: (a: { kind: "ready"; orderId: string } | { kind: "collect"; orderId: string; body: RequestOf<"staffShopCollect">["body"] } | { kind: "cancel"; orderId: string; body: RequestOf<"staffShopCancel">["body"] }) =>
      a.kind === "ready"
        ? api.call("staffShopReady", { params: { orderId: a.orderId } })
        : a.kind === "collect"
          ? api.call("staffShopCollect", { params: { orderId: a.orderId }, body: a.body })
          : api.call("staffShopCancel", { params: { orderId: a.orderId }, body: a.body }),
    onSettled: invalidate,
  });
}

export function useStaffShopProducts() {
  const slug = useGymSlug();
  return useQuery({ queryKey: gymKey(slug, "staff", "shop", "products"), queryFn: () => api.call("staffShopProducts") });
}

export function useProductFlags() {
  const invalidate = useShopInvalidate();
  return useMutation({
    mutationFn: ({ productId, ...body }: { productId: string; inStock?: boolean; isVisible?: boolean }) => api.call("staffShopProductFlags", { params: { productId }, body }),
    onSettled: invalidate,
  });
}

export function useSaveProduct() {
  const invalidate = useShopInvalidate();
  return useMutation({
    mutationFn: ({ productId, body }: { productId: string | null; body: RequestOf<"staffShopSaveProduct">["body"] }) =>
      productId ? api.call("staffShopUpdateProduct", { params: { productId }, body }) : api.call("staffShopSaveProduct", { body }),
    onSuccess: invalidate,
  });
}

export function useArchiveProduct() {
  const invalidate = useShopInvalidate();
  return useMutation({ mutationFn: (productId: string) => api.call("staffShopArchiveProduct", { params: { productId } }), onSuccess: invalidate });
}

export function useProductPhoto() {
  const invalidate = useShopInvalidate();
  return useMutation({
    mutationFn: ({ productId, uri }: { productId: string; uri: string }) => api.call("staffShopProductPhoto", { params: { productId }, file: { uri, name: "product.jpg", type: "image/jpeg" } }),
    onSuccess: invalidate,
  });
}

// ─────────────────────────────── Freeze requests (owners and managers) ───────────────────────────────

export type StaffFreezeRequest = NonNullable<ResponseOf<"staffAlerts">["freezeRequests"]>[number];

/** Approving or declining changes Alerts and that member's profile. */
function useRefreshAlerts() {
  const slug = useGymSlug();
  const qc = useQueryClient();
  return () => Promise.all([qc.invalidateQueries({ queryKey: gymKey(slug, "staff", "alerts") }), qc.invalidateQueries({ queryKey: gymKey(slug, "staff", "member") })]);
}

export function useApproveFreeze() {
  const refresh = useRefreshAlerts();
  return useMutation({ mutationFn: (requestId: string) => api.call("staffFreezeApprove", { params: { requestId } }), onSettled: refresh });
}

export function useDeclineFreeze() {
  const refresh = useRefreshAlerts();
  return useMutation({ mutationFn: (v: { requestId: string; note: string }) => api.call("staffFreezeDecline", { params: { requestId: v.requestId }, body: { note: v.note } }), onSettled: refresh });
}

import type { RequestOf, ResponseOf } from "@fitcrm/shared/api/contract";
import type { Gender } from "@fitcrm/shared/domain/gender";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/hooks/use-session";
import { gymKey } from "./query";
import { api } from "./session";

/**
 * Member app data. Keys start with ["gym", slug] so leaving a gym drops its data. The card
 * (live QR code) and money/attendance history are `sensitive`: kept in memory only, never written
 * to the device's cache. The timetable and membership are cached for offline viewing.
 */

function useGymSlug() {
  return useSession().gym?.slug ?? "none";
}

export function useMemberCard() {
  const slug = useGymSlug();
  return useQuery({
    queryKey: gymKey(slug, "card"),
    queryFn: () => api.call("memberCard"),
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    staleTime: 0,
    gcTime: 60_000,
    meta: { sensitive: true },
  });
}

export function useMembership() {
  const slug = useGymSlug();
  return useQuery({ queryKey: gymKey(slug, "membership"), queryFn: () => api.call("memberMembership") });
}

/** Profile photo and gender (the Home member card): both refresh the membership and card queries. */
function useRefreshMember() {
  const slug = useGymSlug();
  const qc = useQueryClient();
  return () => Promise.all(["membership", "card"].map((k) => qc.invalidateQueries({ queryKey: gymKey(slug, k) })));
}

export function useUploadProfilePhoto() {
  const refresh = useRefreshMember();
  return useMutation({
    mutationFn: (uri: string) => api.call("memberProfilePhoto", { file: { uri, name: "profile.jpg", type: "image/jpeg" } }),
    onSuccess: refresh,
  });
}

export function useSetGender() {
  const refresh = useRefreshMember();
  return useMutation({ mutationFn: (gender: Gender | null) => api.call("memberProfileGender", { body: { gender } }), onSuccess: refresh });
}

export function useMemberClasses() {
  const slug = useGymSlug();
  return useQuery({ queryKey: gymKey(slug, "classes"), queryFn: () => api.call("memberClasses", { query: {} }) });
}

export function useBookClass() {
  const slug = useGymSlug();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (sessionId: string) => api.call("memberBook", { params: { sessionId } }),
    onSettled: () => Promise.all([qc.invalidateQueries({ queryKey: gymKey(slug, "classes") }), qc.invalidateQueries({ queryKey: gymKey(slug, "membership") })]),
  });
}

export function useCancelBooking() {
  const slug = useGymSlug();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (bookingId: string) => api.call("memberCancelBooking", { params: { bookingId } }),
    onSettled: () => Promise.all([qc.invalidateQueries({ queryKey: gymKey(slug, "classes") }), qc.invalidateQueries({ queryKey: gymKey(slug, "membership") })]),
  });
}

const PAGE = 20;

export function useAttendance() {
  const slug = useGymSlug();
  return useInfiniteQuery({
    queryKey: gymKey(slug, "attendance"),
    queryFn: ({ pageParam }) => api.call("memberAttendance", { query: { limit: PAGE, cursor: pageParam } }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    meta: { sensitive: true },
  });
}

export function usePayments() {
  const slug = useGymSlug();
  return useInfiniteQuery({
    queryKey: gymKey(slug, "payments"),
    queryFn: ({ pageParam }) => api.call("memberPayments", { query: { limit: PAGE, cursor: pageParam } }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    meta: { sensitive: true },
  });
}

export function useInvoices() {
  const slug = useGymSlug();
  return useInfiniteQuery({
    queryKey: gymKey(slug, "invoices"),
    queryFn: ({ pageParam }) => api.call("memberInvoices", { query: { limit: PAGE, cursor: pageParam } }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    meta: { sensitive: true },
  });
}

export function useInvoice(invoiceId: string) {
  const slug = useGymSlug();
  return useQuery({ queryKey: gymKey(slug, "invoice", invoiceId), queryFn: () => api.call("memberInvoice", { params: { invoiceId } }), meta: { sensitive: true } });
}

// ── Gym shop ──

export function useShopCatalog() {
  const slug = useGymSlug();
  return useQuery({ queryKey: gymKey(slug, "shop", "products"), queryFn: () => api.call("memberShopCatalog") });
}

/** Server prices and availability for the cart. Keeps the last answer while a changed cart is re-checked. */
export function useCartCheck(lines: { productId: string; option: string | null; quantity: number }[]) {
  const slug = useGymSlug();
  return useQuery({
    queryKey: gymKey(slug, "shop", "cart", { lines }),
    queryFn: () => api.call("memberShopCheckCart", { body: { lines } }),
    enabled: lines.length > 0,
    placeholderData: (previous) => previous,
    staleTime: 0,
  });
}

export function usePlaceShopOrder() {
  const slug = useGymSlug();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { lines: { productId: string; option: string | null; quantity: number }[]; note: string }) => api.call("memberShopPlaceOrder", { body }),
    onSettled: () => qc.invalidateQueries({ queryKey: gymKey(slug, "shop") }),
  });
}

export function useShopOrders() {
  const slug = useGymSlug();
  return useQuery({ queryKey: gymKey(slug, "shop", "orders"), queryFn: () => api.call("memberShopOrders", { query: { page: 1 } }), meta: { sensitive: true } });
}

export function useShopOrder(orderId: string) {
  const slug = useGymSlug();
  return useQuery({ queryKey: gymKey(slug, "shop", "order", orderId), queryFn: () => api.call("memberShopOrder", { params: { orderId } }), meta: { sensitive: true } });
}

export function useCancelShopOrder() {
  const slug = useGymSlug();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (orderId: string) => api.call("memberShopCancelOrder", { params: { orderId } }),
    onSettled: () => qc.invalidateQueries({ queryKey: gymKey(slug, "shop") }),
  });
}

// ── Home screen ──

export function useHomeBanners() {
  const slug = useGymSlug();
  // Signed image links last 5 minutes: refetch after 4 so a cached screen never shows a dead link.
  return useQuery({ queryKey: gymKey(slug, "home-banners"), queryFn: () => api.call("memberHomeBanners"), staleTime: 4 * 60_000 });
}

export function useHomeSummary() {
  const slug = useGymSlug();
  return useQuery({ queryKey: gymKey(slug, "home-summary"), queryFn: () => api.call("memberHomeSummary") });
}

/** The latest 50 check-ins, for the visits chart (enough for 8 weeks of near-daily visits). */
export function useRecentVisits() {
  const slug = useGymSlug();
  return useQuery({
    queryKey: gymKey(slug, "recent-visits"),
    queryFn: () => api.call("memberAttendance", { query: { limit: 50 } }),
    meta: { sensitive: true },
  });
}

export type HomeBanner = ResponseOf<"memberHomeBanners">["banners"][number];

// ─────────────────────────────── Online plan payments ───────────────────────────────

/** Plans the member can buy online (prices change with tax and start days, so never cached on disk). */
export function useOnlinePlans(enabled = true) {
  const slug = useGymSlug();
  return useQuery({ queryKey: gymKey(slug, "online-plans"), queryFn: () => api.call("memberOnlinePlans"), meta: { sensitive: true }, enabled, staleTime: 0 });
}

export function useStartPurchase() {
  return useMutation({ mutationFn: (planId: string) => api.call("memberStartPurchase", { body: { planId } }) });
}

export function fetchPurchase(purchaseId: string): Promise<ResponseOf<"memberPurchase">> {
  return api.call("memberPurchase", { params: { purchaseId } });
}

/** After a paid purchase: the membership, card, home summary and Studio access change. */
export function useRefreshAfterPurchase() {
  const slug = useGymSlug();
  const qc = useQueryClient();
  return () => Promise.all(["membership", "card", "home-summary", "online-plans", "studio"].map((k) => qc.invalidateQueries({ queryKey: gymKey(slug, k) })));
}

// ─────────────────────────────── Freeze requests and guest passes ───────────────────────────────

export type FreezeInfo = ResponseOf<"memberFreeze">;
export type Referrals = ResponseOf<"memberReferrals">;

/** The plan's freeze days and a request waiting for the gym (always fetched fresh: the gym may have answered). */
export function useFreezeInfo() {
  const slug = useGymSlug();
  return useQuery({ queryKey: gymKey(slug, "freeze"), queryFn: () => api.call("memberFreeze"), staleTime: 0 });
}

/** A request changes the freeze screen, Home's plan card and the membership. */
function useRefreshFreeze() {
  const slug = useGymSlug();
  const qc = useQueryClient();
  return () => Promise.all(["freeze", "home-summary", "membership"].map((k) => qc.invalidateQueries({ queryKey: gymKey(slug, k) })));
}

export function useRequestFreeze() {
  const refresh = useRefreshFreeze();
  return useMutation({ mutationFn: (body: RequestOf<"memberFreezeRequest">["body"]) => api.call("memberFreezeRequest", { body }), onSuccess: refresh });
}

export function useCancelFreezeRequest() {
  const refresh = useRefreshFreeze();
  return useMutation({ mutationFn: (requestId: string) => api.call("memberFreezeCancel", { params: { requestId } }), onSettled: refresh });
}

/** Guest passes left, the member's code and link, and the friends they invited (names: memory only). */
export function useReferrals(enabled = true) {
  const slug = useGymSlug();
  return useQuery({ queryKey: gymKey(slug, "referrals"), queryFn: () => api.call("memberReferrals"), meta: { sensitive: true }, enabled });
}

export function useSendGuestPass() {
  const slug = useGymSlug();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: RequestOf<"memberGuestPass">["body"]) => api.call("memberGuestPass", { body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: gymKey(slug, "referrals") }),
  });
}

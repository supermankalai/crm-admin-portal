import { useCallback, useEffect, useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { SHOP_LIMITS } from "@fitcrm/shared/domain/shop";
import { useSession } from "@/hooks/use-session";
import { session } from "@/lib/session";

/**
 * The member's shop cart: on the phone (AsyncStorage key cart:<gymSlug>) until the order is
 * placed, so it survives app restarts. It holds only ids, options and quantities; names and
 * prices always come from the server (cart check), never from here.
 */

export type CartLine = { productId: string; option: string | null; quantity: number };

type Store = { lines: CartLine[]; loaded: boolean; listeners: Set<() => void> };
const stores = new Map<string, Store>();
const EMPTY: CartLine[] = [];

const storageKey = (slug: string) => `cart:${slug}`;

function storeFor(slug: string): Store {
  let s = stores.get(slug);
  if (!s) {
    s = { lines: EMPTY, loaded: false, listeners: new Set() };
    stores.set(slug, s);
  }
  return s;
}

function emit(s: Store) {
  for (const l of s.listeners) l();
}

function write(slug: string, lines: CartLine[]) {
  const s = storeFor(slug);
  s.lines = lines;
  s.loaded = true;
  emit(s);
  void AsyncStorage.setItem(storageKey(slug), JSON.stringify(lines));
}

function isLine(x: unknown): x is CartLine {
  const l = x as CartLine;
  return !!l && typeof l.productId === "string" && (l.option === null || typeof l.option === "string") && Number.isInteger(l.quantity);
}

async function load(slug: string) {
  const s = storeFor(slug);
  if (s.loaded) return;
  try {
    const raw = await AsyncStorage.getItem(storageKey(slug));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!s.loaded) s.lines = Array.isArray(parsed) ? parsed.filter(isLine) : [];
  } catch {
    if (!s.loaded) s.lines = [];
  }
  s.loaded = true;
  emit(s);
}

const same = (l: CartLine, productId: string, option: string | null) => l.productId === productId && l.option === option;
const clampQty = (n: number) => Math.max(1, Math.min(SHOP_LIMITS.maxQty, Math.floor(n)));

export function useCart() {
  const slug = useSession().gym?.slug ?? "none";
  const store = storeFor(slug);
  useEffect(() => void load(slug), [slug]);
  const lines = useSyncExternalStore(
    useCallback(
      (cb: () => void) => {
        store.listeners.add(cb);
        return () => void store.listeners.delete(cb);
      },
      [store],
    ),
    () => store.lines,
  );

  const add = useCallback(
    (productId: string, option: string | null, qty = 1) => {
      const current = storeFor(slug).lines;
      const existing = current.find((l) => same(l, productId, option));
      if (existing) return write(slug, current.map((l) => (l === existing ? { ...l, quantity: clampQty(l.quantity + qty) } : l)));
      if (current.length >= SHOP_LIMITS.maxLines) return;
      write(slug, [...current, { productId, option, quantity: clampQty(qty) }]);
    },
    [slug],
  );
  const setQty = useCallback(
    (productId: string, option: string | null, qty: number) => {
      const current = storeFor(slug).lines;
      write(slug, qty < 1 ? current.filter((l) => !same(l, productId, option)) : current.map((l) => (same(l, productId, option) ? { ...l, quantity: clampQty(qty) } : l)));
    },
    [slug],
  );
  const remove = useCallback((productId: string, option: string | null) => write(slug, storeFor(slug).lines.filter((l) => !same(l, productId, option))), [slug]);
  const clear = useCallback(() => write(slug, []), [slug]);

  return { lines, add, setQty, remove, clear, count: lines.reduce((n, l) => n + l.quantity, 0), loaded: store.loaded };
}

/** Sign-out wipes every gym's cart on this phone, so the next person doesn't inherit it. */
async function clearAllCarts() {
  for (const s of stores.values()) {
    s.lines = EMPTY;
    s.loaded = true;
    emit(s);
  }
  const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith("cart:"));
  if (keys.length) await AsyncStorage.multiRemove(keys);
}
session.onReset(clearAllCarts);

export function __resetCartForTests() {
  stores.clear();
}

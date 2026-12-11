/**
 * A short-lived cache of gateway answers for the booking screens: switching a day or a filter back and forth
 * does not ask MyDoc again (it allows one request per 2 seconds per clinic). Bookings clear it.
 */
const store = new Map<string, { exp: number; value: Promise<unknown> }>();

export function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const hit = store.get(key);
  if (hit && hit.exp > Date.now()) return hit.value as Promise<T>;
  const value = fn().catch((e) => {
    store.delete(key);
    throw e;
  });
  store.set(key, { exp: Date.now() + ttlMs, value });
  return value;
}

export function clearCache(prefix = '') {
  for (const k of store.keys()) if (k.startsWith(prefix)) store.delete(k);
}

/**
 * Hands a loaded object to the next screen without putting it into the URL (route params are strings).
 * The receiving screen falls back to loading by id when the stash is empty, e.g. after a reload.
 */
const items = new Map<string, unknown>();
let n = 0;

export function stash(value: unknown): string {
  const key = `s${++n}`;
  items.set(key, value);
  if (items.size > 50) items.delete(items.keys().next().value as string);
  return key;
}

export function unstash<T>(key: string | undefined): T | undefined {
  return key ? (items.get(key) as T | undefined) : undefined;
}

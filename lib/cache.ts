import "server-only";

type Entry = { until: number; value: Promise<unknown> };
const store = globalThis as unknown as { __maarijCache?: Map<string, Entry>; __maarijSearches?: Map<string, Entry> };
const MAX = 1000;
/** Searches are kept apart, and few of them: anybody can ask for any number of different ones, and they must not push the content out. */
const MAX_SEARCHES = 200;

/**
 * Content is the same for every visitor and changes only with an import, so each server keeps it in memory for a minute
 * (CONTENT_CACHE_SECONDS; 0 switches this off). Many visitors asking at once share one query.
 * Never put anything here that belongs to one learner.
 */
export function cached<T>(key: string, load: () => Promise<T>, room: "content" | "searches" = "content"): Promise<T> {
  const ms = Number(process.env.CONTENT_CACHE_SECONDS || 60) * 1000;
  if (!(ms > 0)) return load();
  const all = room === "searches" ? (store.__maarijSearches ??= new Map()) : (store.__maarijCache ??= new Map());
  const max = room === "searches" ? MAX_SEARCHES : MAX;
  const now = Date.now();
  const hit = all.get(key);
  if (hit && hit.until > now) {
    // the most recently used stay longest
    all.delete(key);
    all.set(key, hit);
    return hit.value as Promise<T>;
  }
  const value = load();
  const drop = () => void (all.get(key)?.value === value && all.delete(key));
  all.set(key, { until: now + ms, value });
  value.then((v) => {
    // an unknown address must not push out real pages
    if (v === null) drop();
    else while (all.size > max) all.delete(all.keys().next().value!);
  }, drop);
  return value;
}

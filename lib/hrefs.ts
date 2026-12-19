import type { ItemView } from "./catalog";
import { nextLesson, type Progress } from "./progress/rules";

/** Where pressing an item goes: the next unfinished lesson, or the book page. */
export function itemHref(i: ItemView, p: Progress): string {
  if (i.access === "video") {
    const l = nextLesson(i, p);
    if (l) return `/learn/lesson/${l.id}`;
  }
  return `/learn/book/${i.slug}`;
}
export const hostName = (h: string) => h.replace(/^www\.|^s\d\.|^ebook\./, "");

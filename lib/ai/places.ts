import { clock, digits, fmt, m } from "../i18n";
import type { Passage } from "./types";

export function placeOf(p: Passage): string {
  if (p.lessonId && p.startS !== null) return `${p.heading ?? ""} ${clock(p.startS)}`.trim();
  const page = p.pageLabel ? fmt(m.book.page, { n: digits(p.pageLabel) }) : "";
  const vol = p.volume ? fmt(m.book.volume, { n: digits(p.volume) }) : "";
  return [p.heading, vol, page].filter(Boolean).join("، ");
}
export const hrefOf = (p: Passage) =>
  p.lessonId ? `/learn/lesson/${p.lessonId}?t=${Math.floor(p.startS ?? 0)}` : `/learn/book/${p.resourceSlug}?p=${p.seq ?? 1}`;

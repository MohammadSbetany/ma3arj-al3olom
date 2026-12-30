import type { ItemView, LinkInfo } from "./catalog";
import { digits } from "./i18n";
import { nextLesson, type Progress } from "./progress/rules";

/** Whether pressing an item leads anywhere: a title without a link is only shown. */
export const canOpen = (i: Pick<ItemView, "access">) => i.access !== "none";

/** Where pressing an item goes: the next unfinished lesson, or the book page. */
export function itemHref(i: ItemView, p: Progress): string {
  if (i.access === "video") {
    const l = nextLesson(i, p);
    if (l) return `/learn/lesson/${l.id}`;
  }
  // a book may sit in several sciences: the page marks the place it was opened from
  return `/learn/book/${i.slug}?item=${i.id}`;
}

const SAAID = /^https?:\/\/(?:www\.)?saaid\.org\/book\/(?:open\.php\?|downloadurl\.php\?type=(\w+)&).*\b(?:id|book)=(\d+)/;
/** A file in Google Drive: Drive shows the PDF or Word file itself, on every device. */
export const inDrive = (url: string) => /^https:\/\/drive\.google\.com\/file\/d\//.test(url);
/** Whether an address gives the book itself: a file the browser opens, or downloads when it cannot. */
export const isFile = (url: string) => SAAID.test(url) || inDrive(url) || /\.(pdf|rar|zip|docx?)$/i.test(new URL(url).pathname);
/** Whether a browser can only download it: saaid.org sends every file that way, and an archive or a Word file cannot be shown. */
export const mustDownload = (url: string) => SAAID.test(url) || /\.(rar|zip|docx?)$/i.test(new URL(url).pathname) || /^https:\/\/drive\.google\.com\/uc\?.*\bexport=download\b/.test(url);
/** Whether an address is a sound file the browser plays itself. */
export const isAudio = (url: string) => /\.(mp3|m4a|ogg)$/i.test(new URL(url).pathname);
/**
 * The addresses to open in a new tab, each book once; a label is kept only when it names a part of the book.
 * saaid.org has no page to read a book on, so its file is downloaded directly, as PDF when it offers both forms.
 */
export function openLinks(links: LinkInfo[]): { url: string; part: string | null }[] {
  const out = new Map<string, { url: string; part: string | null }>();
  for (const l of links) {
    const [, type = "pdf", id] = SAAID.exec(l.url) ?? [];
    const key = id ? `saaid:${id}` : l.url;
    const url = id ? `https://saaid.org/book/downloadurl.php?type=${type}&id=${id}` : l.url;
    if (!out.has(key) || (id && type === "pdf")) out.set(key, { url, part: l.label && !l.label.startsWith("تحميل") ? l.label : null });
  }
  return [...out.values()];
}

/** A volume's button: its number ("ج 3" is "الجزء ٣"), and what it covers when the source says so. */
export function volume(label: string): { name: string; about: string | null } {
  const [, name, about] = /^(.+?)\s*:\s*(.+)$/.exec(label) ?? [null, label, null];
  return { name: digits(name.replace(/^ج(?=\s*\d)\s*/, "الجزء ").replace(/^مجلد(?=\s*\d)\s*/, "المجلد ")), about: about && digits(about) };
}

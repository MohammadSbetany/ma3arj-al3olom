import { describe, expect, it } from "vitest";
import { apply, supersede, type Entry } from "@/lib/client/progress-store";
import { isAudio, isFile, mustDownload, openLinks, volume } from "@/lib/hrefs";
import { emptyProgress } from "@/lib/progress/rules";

const finish: Entry = { type: "lesson", id: 1, position: 95, watched: [[0, 95]], done: true, at: 1 };
const undo: Entry = { type: "undo", id: 1, position: 0, watched: [], at: 2 };
const again: Entry = { type: "lesson", id: 1, position: 5, watched: [[0, 5]], done: false, at: 3 };

describe("undoing a finished lesson", () => {
  it("clears the mark, and a later save does not bring it back", () => {
    const p = [finish, undo, again].reduce(apply, emptyProgress());
    expect(p.lessons[1]).toEqual({ position: 5, watched: [[0, 5]], done: false, at: 3 });
  });
  it("cancels saves still waiting for the same lesson only", () => {
    const other: Entry = { ...finish, id: 2 };
    expect(supersede([finish, other], undo)).toEqual([other, undo]);
    expect(supersede([undo], again)).toEqual([undo, again]);
    expect(supersede([{ type: "item", id: 1, done: true }], undo)).toHaveLength(2);
  });
});

describe("book links", () => {
  const link = (url: string, label: string | null = null) => ({ url, label, host: new URL(url).host });
  it("downloads directly from saaid.org, once, as PDF", () => {
    const at = "https://saaid.org/book/downloadurl.php";
    const pdf = [{ url: `${at}?type=pdf&id=12803`, part: null }];
    const rar = link(`${at}?type=rar&id=12803`, "تحميل PDF (مضغوط RAR)");
    expect(openLinks([link(`${at}?type=pdf&id=12803`), rar])).toEqual(pdf);
    expect(openLinks([rar, link(`${at}?type=pdf&id=12803`)])).toEqual(pdf);
    expect(openLinks([rar])).toEqual([{ url: rar.url, part: null }]);
    expect(openLinks([link("https://saaid.org/book/open.php?book=12803")])).toEqual(pdf);
  });
  it("knows which files a browser can only download", () => {
    for (const u of ["https://saaid.org/book/downloadurl.php?type=pdf&id=1", "https://a.univeyes.net/x/1.zip", "https://b.net/1.rar", "https://b.net/1.doc", "https://b.net/1.DOCX", "https://drive.google.com/uc?export=download&id=1"]) expect(mustDownload(u), u).toBe(true);
    for (const u of ["https://archive.org/download/a/1.pdf", "https://drive.google.com/file/d/1/view", "https://archive.org/details/a"]) expect(mustDownload(u), u).toBe(false);
  });
  it("tells a file from a page about the book", () => {
    for (const u of ["https://archive.org/download/a/1.PDF", "https://a.univeyes.net/x/1.zip", "https://b.net/1.doc?x=1", "https://drive.google.com/file/d/1/view", "https://saaid.org/book/open.php?book=12803"]) expect(isFile(u), u).toBe(true);
    for (const u of ["https://archive.org/details/a", "https://drive.google.com/drive/folders/1", "https://www.noor-book.com/كتاب-النحو-pdf", "https://ebook.univeyes.com/105818"]) expect(isFile(u), u).toBe(false);
  });

  it("knows a sound file the browser plays from a page or a book", () => {
    for (const u of ["https://archive.org/download/a/001.mp3", "https://archive.org/download/a/Lesson_01.MP3", "https://b.net/1.m4a?x=1"]) expect(isAudio(u), u).toBe(true);
    for (const u of ["https://archive.org/details/a", "https://archive.org/download/a/1.pdf", "https://archive.org/download/a/01.rm"]) expect(isAudio(u), u).toBe(false);
  });
  it("keeps volumes and other addresses", () => {
    expect(openLinks([link("https://archive.org/download/a/1.pdf", "ج1"), link("https://archive.org/download/a/2.pdf", "ج2")]))
      .toEqual([{ url: "https://archive.org/download/a/1.pdf", part: "ج1" }, { url: "https://archive.org/download/a/2.pdf", part: "ج2" }]);
  });
  it("names a volume by its number, with what it covers", () => {
    expect(["ج1", "ج 5 : 101 - 120", "مجلد 12", "المجلد 3: البيوع: 2", "مقدمة التحقيق", "جامع فهارس الثقات"].map(volume)).toEqual([
      { name: "الجزء ١", about: null }, { name: "الجزء ٥", about: "١٠١ - ١٢٠" }, { name: "المجلد ١٢", about: null },
      { name: "المجلد ٣", about: "البيوع: ٢" }, { name: "مقدمة التحقيق", about: null }, { name: "جامع فهارس الثقات", about: null },
    ]);
  });
});

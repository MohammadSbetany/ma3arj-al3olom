// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BookView } from "@/components/book-view";
import { ContinueCard } from "@/components/continue-card";
import { LessonView } from "@/components/lesson-view";
import { ScienceBoard } from "@/components/science-board";
import { forgetRecent } from "@/lib/client/progress-store";
import { m } from "@/lib/i18n";
import { emptyProgress, type Progress } from "@/lib/progress/rules";
import { book, calls, group, item, lesson, row, saved, science, series, serve, stage, withPage } from "./helpers";

withPage();
beforeEach(() => forgetRecent());
const P = (o: Partial<Progress> = {}): Progress => ({ ...emptyProgress(), ...o });
const button = (name: string | RegExp) => screen.getByRole("button", { name });

describe("a science's page", () => {
  const board = (s = science([]), o: { selected?: number; signedIn?: boolean; progress?: Progress } = {}) =>
    render(<ScienceBoard science={s} signedIn={o.signedIn ?? true} initial={o.progress ?? P()} selected={o.selected ?? null} />);
  const two = () => science([stage(1, [group([item()])], { goal: "هدف", authorNote: "توجيه", pending: 2 }), stage(2, [group([series()], { id: 6 })])], { summary: "ملخص" });

  it("starts at the first step and shows the stage's notes", async () => {
    board(two());
    expect(screen.getByRole("link", { name: m.science.start }).getAttribute("href")).toBe("/learn/book/kitab?item=1");
    for (const t of ["هدف", "ملخص", /توجيه/, /٢ من مراجع/]) expect(screen.getAllByText(t).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("link", { name: m.science.start }));
    await waitFor(() => expect(saved()).toEqual([{ type: "enroll", id: 7 }]));
  });
  it("continues at the next step, and says when everything is done", () => {
    const first = board(two(), { progress: P({ items: { 1: true } }) });
    expect(screen.getByRole("link", { name: m.science.continue }).getAttribute("href")).toBe("/learn/lesson/21");
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("المرحلة 2");
    first.unmount();
    const done = { watched: [], position: 0, done: true, at: 1 };
    board(two(), { progress: P({ items: { 1: true }, lessons: { 21: done, 22: done } }) });
    expect(screen.getByText(m.science.done)).toBeTruthy();
  });
  it("lists prerequisites, side chapters and optional-only stages", () => {
    const need = { kind: "required" as const, note: "سبب", science: "علم آخر", slug: "akhar", stage: "المرحلة الأولى", number: 1 };
    board(science([stage(1, [group([item()])], { prerequisites: [need, { ...need, slug: "x", kind: "recommended" }] }), stage(2, []), stage(3, [group([item({ id: 9, role: "optional" })])], { title: "التوسع: باب" })]), { selected: 1 });
    expect(screen.getByText(new RegExp(m.science.required))).toBeTruthy();
    expect(screen.getByText(new RegExp(m.science.recommended))).toBeTruthy();
    expect(screen.getByRole("link", { name: "باب" }).getAttribute("href")).toBe("?stage=3");
  });
  it("numbers the steps as the book does, and flags the optional ones instead", () => {
    const g = (id: number, title: string, o = {}) => group([item({ id, title, ...o })], { id });
    board(science([stage(1, [g(1, "أول"), g(2, "زيادة", { role: "optional" }), g(3, "مرجع عند اللزوم", { role: "reference" }), g(4, "ثان")])]));
    const rows = [...document.querySelectorAll("ol > li")].map((x) => x.textContent!);
    expect(rows.map((x) => /^[١-٩]/.exec(x)?.[0] ?? null)).toEqual(["١", null, null, "٢"]);
    expect(rows[1]).toContain(m.role.optional);
    expect(rows[2]).toContain(m.role.reference);
    expect(rows[0]).not.toContain(m.role.optional);
  });
  it("numbers a stage that is optional as a whole", () => {
    board(science([stage(1, [1, 2].map((id) => group([item({ id, role: "optional" })], { id })))]));
    expect([...document.querySelectorAll("ol > li")].map((x) => x.textContent![0])).toEqual(["١", "٢"]);
    expect(screen.queryByText(m.role.optional)).toBeNull();
  });
  it("shows a title without a link, lets it be marked, and starts at what can be opened", async () => {
    const none = item({ id: 4, title: "كتاب بلا رابط", access: "none" });
    board(science([stage(1, [group([none]), group([item()], { id: 6 })])]));
    expect(screen.queryByRole("link", { name: none.title })).toBeNull();
    expect(screen.getByText(m.item.noLink)).toBeTruthy();
    expect(screen.getByRole("link", { name: m.science.start }).getAttribute("href")).toBe("/learn/book/kitab?item=1");
    fireEvent.click(button(new RegExp(none.title)));
    await waitFor(() => expect(saved()).toEqual([{ type: "item", id: 4, done: true }]));
  });
  it("gives each part of a short series its own button", () => {
    board(science([stage(1, [group([series()])])]));
    const parts = screen.getAllByRole("link", { name: /^الجزء/ });
    expect(parts.map((x) => x.getAttribute("href"))).toEqual(["/learn/lesson/21", "/learn/lesson/22"]);
  });
  it("prints the author's text paragraph by paragraph, before the steps: all of it open", () => {
    const s = science([stage(1, [group([item()])], { authorNote: "١- فقرة أولى\nفقرة ثانية\n———\n(١) حاشية" })], { authorNote: "مقدمة العلم", field: { slug: "f", title: "المجال", authorNote: "مقدمة المجال" } });
    board(s);
    const box = screen.getByText(m.science.authorNote).closest("details")!;
    expect([...box.querySelectorAll("p")].map((x) => x.textContent)).toEqual(["١- فقرة أولى", "فقرة ثانية", "(١) حاشية"]);
    expect(box.compareDocumentPosition(document.querySelector("section ol")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect([...document.querySelectorAll("details")].map((x) => [x.open, x.textContent])).toEqual([[true, expect.stringContaining("مقدمة المجال")], [true, expect.stringContaining("مقدمة العلم")], [true, expect.stringContaining("فقرة أولى")]]);
  });
  it("explains an extra-only stage, an empty stage and a science with nothing yet", () => {
    const extra = board(science([stage(1, [group([item({ role: "optional" })])])]));
    expect(screen.getByText(m.science.extraOnly)).toBeTruthy();
    extra.unmount();
    const empty = board(science([stage(1, []), stage(2, [group([item()])])]), { selected: 1 });
    expect(screen.getByText(m.science.allHidden)).toBeTruthy();
    empty.unmount();
    board(science([stage(1, [])]));
    expect(screen.getByText(m.home.soonNote)).toBeTruthy();
  });
  it("shows the note of a step", () => {
    board(science([stage(1, [group([item()], { note: "ملاحظة تجريبية" })])]));
    expect(screen.getByText("ملاحظة تجريبية")).toBeTruthy();
  });
  it("lets the learner choose, change and drop an alternative", async () => {
    const g = group([item({ id: 1, option: 1 }), item({ id: 2, option: 2, title: "البديل" })], { rule: "choose", chooseN: 1 });
    board(science([stage(1, [g])]));
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: m.science.pick })[1]);
    await user.click(screen.getByRole("button", { name: m.science.pick }));
    await user.click(screen.getByRole("button", { name: m.science.picked }));
    await waitFor(() => expect(saved()).toEqual([[2], [1], []].map((options) => ({ type: "choice", id: 5, options }))));
  });
  it("keeps the last choices when several are allowed", async () => {
    const g = group([1, 2, 3].map((n) => item({ id: n, option: n, title: `بديل ${n}` })), { rule: "choose", chooseN: 2 });
    board(science([stage(1, [g])]), { signedIn: false });
    for (let i = 0; i < 3; i++) fireEvent.click(screen.getAllByRole("button", { name: m.science.pick })[0]);
    expect(JSON.parse(localStorage.getItem("maarij.guest")!).choices[5]).toHaveLength(2);
    expect(calls).toHaveLength(0);
  });
  it("puts a mark beside a title only when it has no link, and shows progress in a series", async () => {
    const link = item({ id: 3, kind: "video", title: "مقطع خارجي", role: "memorize", links: [{ label: null, host: "www.youtube.com", url: "https://www.youtube.com/x" }] });
    board(science([stage(1, [group([item({ note: "ملاحظة", linkNote: "تنبيه" }), series({ role: "parallel" }), link, item({ id: 4, title: "بلا رابط", access: "none", links: [] })])])]), { progress: P({ lessons: { 21: { watched: [[0, 100]], position: 0, done: true, at: 1 } } }) });
    expect(screen.getByText("الدرس ٢ من ٢")).toBeTruthy();
    expect(screen.getByRole("link", { name: "مقطع خارجي" }).getAttribute("href")).toMatch(/^\/learn\/book\//);
    expect(screen.queryByRole("link", { name: /youtube\.com/ })).toBeNull();
    expect(screen.getAllByRole("button", { name: new RegExp(m.item.markDone) })).toHaveLength(1);
    const mark = button(new RegExp(`${m.item.markDone}: بلا رابط`));
    fireEvent.click(mark);
    expect(mark.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(mark);
    await waitFor(() => expect(saved().map((e) => (e as unknown as { done: boolean }).done)).toEqual([true, false]));
  });
});

describe("a book's page", () => {
  const view = (b = book(), signedIn = true, progress = P()) => render(<BookView book={b} signedIn={signedIn} initial={progress} openAt={null} />);
  it("opens in a new tab with the agreed title, and is marked and unmarked", async () => {
    view(book({ edition: "الأولى", publisher: "دار", linkNote: "تنبيه" }));
    const open = screen.getByRole("link", { name: /^فتح الكتب/ });
    expect([open.getAttribute("target"), open.getAttribute("href")]).toEqual(["_blank", "https://archive.org/download/a/1.pdf"]);
    expect(open.textContent).not.toContain("archive.org");
    fireEvent.click(button(m.item.markRead));
    expect(button(m.item.done).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button(m.item.done));
    expect(button(m.item.markRead)).toBeTruthy();
    await waitFor(() => expect(saved()).toHaveLength(3));
  });
  it("still shows the mark after going back and opening it again", () => {
    const first = view();
    fireEvent.click(button(m.item.markRead));
    first.unmount();
    view();
    expect(button(m.item.done)).toBeTruthy();
  });
  it("lists parts by name, or by number when they have none", () => {
    const l = (n: number, label: string | null) => ({ label, host: "a.org", url: `https://a.org/${n}.pdf` });
    view(book({ links: [l(1, "ج1"), l(2, null), l(3, "المجلد 3: الطهارة")] }));
    const list = within(screen.getByRole("region", { name: "فتح الكتب" }));
    expect(list.getAllByRole("link").map((a) => a.querySelector("bdi")!.textContent)).toEqual(["الجزء ١", "٢", "المجلد ٣"]);
    expect(list.getAllByRole("link")[2].textContent).toContain("الطهارة");
  });
  it("says so when only a page about the book is known, not the book itself", () => {
    const page = { label: "ج2", host: "www.noor-book.com", url: "https://www.noor-book.com/a-pdf" };
    const alone = view(book({ links: [page] }));
    expect(screen.getByRole("link", { name: new RegExp(m.item.bookPage) })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /فتح الكتب/ })).toBeNull();
    alone.unmount();
    view(book({ links: [{ label: "ج1", host: "a.org", url: "https://a.org/1.pdf" }, page] }));
    const [file, web] = within(screen.getByRole("region", { name: "فتح الكتب" })).getAllByRole("link");
    expect([file.textContent!.includes(m.item.bookPage), web.textContent!.includes(m.item.bookPage)]).toEqual([false, true]);
  });
  it("handles an article, a missing link and a book outside the path", () => {
    const a = view(book({ kind: "article" }));
    expect(screen.getByRole("link", { name: new RegExp(m.item.openArticle) })).toBeTruthy();
    a.unmount();
    view(book({ links: [], context: null, itemId: null }));
    expect(screen.queryByRole("button", { name: m.item.markRead })).toBeNull();
    expect(screen.queryByRole("link", { name: /فتح/ })).toBeNull();
  });
  it("shows the Internet Archive's own reader when that is allowed", () => {
    view(book({ access: "embed", archiveId: "a b" }));
    expect(screen.getByTitle("كتاب تجريبي").getAttribute("src")).toBe("https://archive.org/embed/a%20b");
  });
});

describe("reading inside the app", () => {
  const pages = (from: number) => [0, 1, 2, 3, 4].map((n) => ({ seq: from + n, volume: "2", label: String(100 + from + n), body: `نص الصفحة ${from + n}`, footnotes: n ? null : "حاشية", review: n === 0 }));
  const text = () => book({ access: "text", pages: 12, sections: [{ id: 1, parentId: null, title: "باب", seq: 1 }, { id: 2, parentId: 1, title: "فصل", seq: 7 }] });
  beforeEach(() => serve((url) => {
    const u = new URL(url, "http://x");
    if (u.pathname.endsWith("/search")) return Response.json({ hits: u.searchParams.get("q") === "شيء" ? [{ seq: 9, label: "109", volume: null, snippet: "مقتطف" }] : [] });
    if (u.searchParams.has("label")) return u.searchParams.get("label") === "105" ? Response.json({ seq: 5 }) : Response.json({}, { status: 404 });
    return Response.json(url.includes("/pages") ? { pages: pages(Number(u.searchParams.get("from"))) } : {});
  }));
  const open = (openAt: number | null = null, progress = P()) => render(<BookView book={text()} signedIn initial={progress} openAt={openAt} />);

  it("turns pages, resizes the text and jumps to a printed page", async () => {
    open();
    expect(await screen.findByText("نص الصفحة 1")).toBeTruthy();
    expect(screen.getByText("حاشية")).toBeTruthy();
    expect(screen.getByText(m.book.review)).toBeTruthy();
    expect((button(m.book.prev) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button(m.book.next));
    expect(await screen.findByText("نص الصفحة 2")).toBeTruthy();
    fireEvent.click(button(m.book.prev));
    fireEvent.click(button(m.book.fontUp));
    expect((await screen.findByText("نص الصفحة 1")).parentElement!.style.fontSize).toBe("22px");
    fireEvent.click(button(m.book.fontDown));
    const go = async (n: string) => {
      fireEvent.change(screen.getByLabelText(m.book.goTo), { target: { value: n } });
      await act(async () => fireEvent.submit(screen.getByLabelText(m.book.goTo).closest("form")!));
    };
    await go("");
    await go("١٠٥");
    expect(await screen.findByText("نص الصفحة 5")).toBeTruthy();
    await go("999");
    expect((await screen.findByRole("alert")).textContent).toBe(m.book.noPages);
  });
  it("resumes, opens a cited page, and counts a page after ten seconds", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    open(null, P({ books: { 11: { last: 6, read: [[1, 3]], at: 1 } } }));
    await screen.findByText("نص الصفحة 6");
    await act(() => vi.advanceTimersByTimeAsync(10_500));
    expect(saved().at(-1)).toMatchObject({ type: "book", id: 11, last: 6, read: [[1, 3], [6, 7]] });
    vi.useRealTimers();
  });
  it("opens a chapter or a search result from the drawer", async () => {
    open(3);
    await screen.findByText("نص الصفحة 3");
    const user = userEvent.setup();
    await user.click(button(m.book.contents));
    await user.click(button("فصل"));
    expect(await screen.findByText("نص الصفحة 7")).toBeTruthy();
    await user.click(button(m.book.contents));
    await user.type(screen.getByPlaceholderText(m.book.searchIn), "شيء");
    await user.click(await screen.findByRole("button", { name: /مقتطف/ }));
    expect(await screen.findByText("نص الصفحة 9")).toBeTruthy();
    await user.click(button(m.book.contents));
    await user.clear(screen.getByPlaceholderText(m.book.searchIn));
    await user.type(screen.getByPlaceholderText(m.book.searchIn), "لاشيء");
    expect(await screen.findByText(/لا نتائج/)).toBeTruthy();
  });
  it("says when the text cannot be loaded", async () => {
    serve(() => Response.json({}, { status: 500 }));
    open();
    expect(await screen.findByText(m.common.error)).toBeTruthy();
  });
});

const pdf = vi.hoisted(() => ({ fail: false }));
vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: {},
  getDocument: () => ({
    promise: pdf.fail ? Promise.reject(new Error("x")) : Promise.resolve({
      numPages: 2, loadingTask: { destroy: async () => {} },
      getPage: async () => ({ getViewport: ({ scale }: { scale: number }) => ({ width: 100 * scale, height: 200 * scale }), render: () => ({ cancel() {}, promise: Promise.resolve() }) }),
    }),
  }),
}));
describe("a permitted PDF", () => {
  const open = () => render(<BookView book={book({ access: "pdf", pages: 2 })} signedIn initial={P()} openAt={null} />);
  it("turns pages and counts them", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    open();
    await waitFor(() => expect((button(m.book.next) as HTMLButtonElement).disabled).toBe(false));
    await act(() => vi.advanceTimersByTimeAsync(10_500));
    fireEvent.click(button(m.book.next));
    expect(screen.getByRole("img", { name: "ص ٢" })).toBeTruthy();
    await waitFor(() => expect(saved().at(-1)).toMatchObject({ type: "book", last: 1, read: [[1, 2]] }));
    fireEvent.click(button(m.book.prev));
    vi.useRealTimers();
  });
  it("says when it cannot be opened", async () => {
    pdf.fail = true;
    open();
    expect(await screen.findByText(m.book.pdfFail)).toBeTruthy();
    pdf.fail = false;
  });
});

/** YouTube's player, moved by hand. */
type Events = { onReady(): void; onStateChange(e: { data: number }): void; onError(e: { data: number }): void };
const yt = { t: 0, on: {} as Events, opened: 0, seeks: [] as number[], paused: 0 };
class FakePlayer {
  constructor(_: HTMLElement, o: { playerVars: { start: number }; events: Events }) {
    yt.on = o.events;
    yt.opened = yt.t = o.playerVars.start;
    queueMicrotask(() => o.events.onReady());
  }
  getCurrentTime() { return yt.t; }
  getDuration() { return 100; }
  getPlaybackRate() { return 1; }
  seekTo(s: number) { yt.t = s; yt.seeks.push(s); }
  playVideo() { yt.on.onStateChange({ data: 1 }); }
  pauseVideo() { yt.paused++; }
  destroy() {}
}
describe("a lesson's page", () => {
  beforeEach(() => {
    Object.assign(yt, { t: 0, opened: -1, seeks: [], paused: 0 });
    window.YT = { Player: FakePlayer } as unknown as typeof window.YT;
    serve((url) => (url.includes("/transcript") ? Response.json({ source: "faqieh", segments: [{ s: 0, e: 10, t: "سطر أول" }, { s: 10, e: 20, t: "سطر ثان" }] }) : Response.json({})));
  });
  const view = (o: { data?: ReturnType<typeof lesson>; signedIn?: boolean; progress?: Progress; startAt?: number } = {}) =>
    render(<LessonView data={o.data ?? lesson()} signedIn={o.signedIn ?? true} initial={o.progress ?? P()} startAt={o.startAt ?? null} />);
  const ready = () => waitFor(() => expect(yt.opened).toBeGreaterThanOrEqual(0));

  it("is marked as finished and unmarked again", async () => {
    view();
    await ready();
    fireEvent.click(button(m.lesson.finish));
    const done = button(m.lesson.finished);
    expect(done.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(done);
    expect(button(m.lesson.finish).getAttribute("aria-pressed")).toBe("false");
    await waitFor(() => expect(saved().map((e) => e.type)).toEqual(["enroll", "lesson", "undo"]));
  });
  it("a lesson watched to the end starts over when unmarked; one marked early keeps its place", async () => {
    const at = (to: number) => P({ lessons: { 22: { watched: [[0, to]], position: to, done: true, at: 1 } } });
    const full = view({ progress: at(100), startAt: 100 });
    await ready();
    await act(async () => {});
    fireEvent.click(button(m.lesson.finished));
    await waitFor(() => expect(saved().at(-1)).toMatchObject({ type: "undo", watched: [], position: 0 }));
    expect(yt.seeks).toEqual([0]);
    full.unmount();
    forgetRecent();
    yt.opened = -1;
    view({ progress: at(40), startAt: 40 });
    await ready();
    await act(async () => {});
    fireEvent.click(button(m.lesson.finished));
    await waitFor(() => expect(saved().at(-1)).toMatchObject({ type: "undo", watched: [[0, 40]], position: 40 }));
  });
  it("counts what was really played, and saves on pause and when the page is hidden", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    view();
    await ready();
    await act(async () => yt.on.onStateChange({ data: 1 }));
    for (let i = 0; i < 6; i++) {
      yt.t += 1;
      await act(() => vi.advanceTimersByTimeAsync(1000));
    }
    await act(async () => yt.on.onStateChange({ data: 2 }));
    await waitFor(() => expect(saved().at(-1)).toMatchObject({ type: "lesson", id: 22, watched: [[0, 6]], done: false }));
    const send = vi.fn<(url: string, body: Blob) => boolean>(() => true);
    Object.defineProperty(navigator, "sendBeacon", { value: send, configurable: true });
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(send).toHaveBeenCalledWith("/api/progress", expect.anything());
    expect(yt.paused).toBe(1);
    send.mockReturnValue(false);
    act(() => void window.dispatchEvent(new Event("pagehide")));
    vi.useRealTimers();
  });
  it("saves every fifteen seconds and finishes at ninety percent", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    view();
    await ready();
    await act(async () => yt.on.onStateChange({ data: 1 }));
    for (let i = 0; i < 95; i++) {
      yt.t += 1;
      await act(() => vi.advanceTimersByTimeAsync(1000));
    }
    expect(saved().filter((e) => e.type === "lesson").length).toBeGreaterThanOrEqual(5);
    await act(async () => yt.on.onStateChange({ data: 0 }));
    expect(button(m.lesson.finished)).toBeTruthy();
    vi.useRealTimers();
  });
  it("a guest resumes from this browser, and a finished lesson starts over", async () => {
    const keep = (done: boolean) => P({ lessons: { 22: { watched: [], position: 55, done, at: 1 } } });
    view({ progress: keep(false) }).unmount();
    expect(yt.opened).toBe(-1);
    view({ progress: keep(false) });
    await waitFor(() => expect(yt.opened).toBe(55));
  });
  it("follows the transcript and moves the video", async () => {
    view();
    await ready();
    const user = userEvent.setup();
    await user.click(screen.getByRole("tab", { name: m.lesson.transcript }));
    await user.click(await screen.findByRole("button", { name: /سطر ثان/ }));
    expect(yt.seeks).toEqual([10]);
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([m.lesson.transcript, m.lesson.lessons]);
  });
  it("opens nothing beside the video when there is no transcript and no series", async () => {
    const one = view({ data: lesson({ transcript: false, lessons: [row(22)] }) });
    await ready();
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(calls.some((c) => c.url.includes("/transcript"))).toBe(false);
    one.unmount();
    view({ data: lesson({ transcript: false }) });
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([m.lesson.lessons]);
  });
  it("moves between available lessons and lists them all", async () => {
    view({ progress: P({ lessons: { 21: { watched: [], position: 0, done: true, at: 1 } } }) });
    await ready();
    expect(screen.getByRole("link", { name: m.lesson.next }).getAttribute("href")).toBe("/learn/lesson/24");
    expect(screen.getByRole("link", { name: m.lesson.prev }).getAttribute("href")).toBe("/learn/lesson/21");
    expect(screen.getByText(m.lesson.unavailable)).toBeTruthy();
    expect(screen.getByRole("link", { name: /درس 22/ }).getAttribute("aria-current")).toBe("true");
  });
  it("shows the way to YouTube when a video is gone or cannot be embedded, and reports it", async () => {
    const gone = view({ data: lesson({ lesson: row(22, { available: false }), lessons: [], context: null }) });
    expect(screen.getByText(m.lesson.gone)).toBeTruthy();
    gone.unmount();
    view();
    await ready();
    act(() => yt.on.onError({ data: 5 }));
    expect(screen.queryByText(m.lesson.broken)).toBeNull();
    act(() => yt.on.onError({ data: 150 }));
    expect(screen.getByRole("link", { name: m.lesson.onYoutube }).getAttribute("href")).toContain("yt22");
    expect(calls.find((c) => c.url === "/api/reports")?.body).toMatchObject({ kind: "broken_video", lessonId: 22 });
  });
});

describe("loading YouTube", () => {
  it("loads its script once, and says when it is blocked", async () => {
    vi.resetModules();
    window.YT = undefined;
    const { Player } = await import("@/components/player");
    const props = { videoId: "a", title: "ع", start: 0, onSample() {}, onSave() {}, onError() {}, ref: { current: null } };
    render(<Player {...props} />);
    const script = document.head.querySelector<HTMLScriptElement>('script[src*="iframe_api"]')!;
    act(() => script.onerror!(new Event("error")));
    expect(await screen.findByText(m.lesson.broken)).toBeTruthy();
    script.remove();
    yt.opened = -1;
    render(<Player {...props} videoId="b" />);
    window.YT = { Player: FakePlayer } as unknown as typeof window.YT;
    act(() => window.onYouTubeIframeAPIReady!());
    await waitFor(() => expect(yt.opened).toBe(0));
  });
});

it("home offers the last place, the account's before this browser's", () => {
  const { container, rerender } = render(<ContinueCard server={null} />);
  expect(container.innerHTML).toBe("");
  render(<BookView book={book()} signedIn={false} initial={P()} openAt={null} />).unmount();
  rerender(<ContinueCard server={null} />);
  expect(screen.getByRole("link").getAttribute("href")).toBe("/learn/book/kitab?item=1");
  rerender(<ContinueCard server={{ href: "/learn/lesson/1", title: "درس", sub: "" }} />);
  expect(screen.getByRole("link").getAttribute("href")).toBe("/learn/lesson/1");
});

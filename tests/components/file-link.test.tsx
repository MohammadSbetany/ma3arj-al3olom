// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BookView } from "@/components/book-view";
import { FileLink } from "@/components/file-link";
import { m } from "@/lib/i18n";
import { emptyProgress } from "@/lib/progress/rules";
import { book, withPage } from "./helpers";

withPage();
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
const ANDROID = "Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36";
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15";
const FORCED = "https://saaid.org/book/downloadurl.php?type=pdf&id=1", PDF = "https://archive.org/download/a/1.pdf";
const on = (userAgent: string, standalone?: boolean) => vi.stubGlobal("navigator", new Proxy(window.navigator, {
  get: (t, k) => (k === "userAgent" ? userAgent : k === "standalone" ? standalone : k === "clipboard" ? { writeText: copy } : Reflect.get(t, k, t)),
}));
const copy = vi.fn(async () => {});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); copy.mockReset(); });
const link = () => screen.getByRole("link");
const show = (url: string) => render(<BookView book={book({ links: [{ url, label: null, host: "x" }] as never })} signedIn={false} initial={emptyProgress()} openAt={null} />);
const opener = () => screen.getByRole("link", { name: new RegExp(m.item.openBook) });

describe("a book's file", () => {
  it.each([["a computer", MAC, undefined], ["Safari on an iPhone", IPHONE, false], ["Android", ANDROID, undefined], ["an Android home-screen app", ANDROID, true], ["a Mac app", MAC, true]])("is a plain link on %s", (_, ua, standalone) => {
    on(ua, standalone);
    for (const url of [FORCED, PDF]) {
      const { unmount } = show(url);
      expect([opener().getAttribute("href"), opener().getAttribute("target")]).toEqual([url, "_blank"]);
      expect(screen.queryByText(m.iphone.save)).toBeNull();
      unmount();
    }
  });
  it("opens in Safari from the iPhone's home screen when it must be downloaded, and a PDF stays in the app", () => {
    on(IPHONE, true);
    const { unmount } = show(FORCED);
    expect([opener().getAttribute("href"), opener().getAttribute("target")]).toEqual([`x-safari-${FORCED}`, null]);
    expect(screen.queryByText(m.iphone.save)).toBeNull();
    unmount();
    show(PDF);
    expect([opener().getAttribute("href"), opener().getAttribute("target")]).toEqual([PDF, "_blank"]);
    expect(screen.getByText(m.iphone.save)).toBeTruthy();
  });
  it("says what to do when Safari did not open, and stays quiet when it did", async () => {
    vi.useFakeTimers();
    on(IPHONE, true);
    render(<FileLink url={FORCED}>كتاب</FileLink>);
    link().addEventListener("click", (e) => e.preventDefault());
    fireEvent.click(link());
    fireEvent(document, new Event("visibilitychange"));
    act(() => void vi.advanceTimersByTime(2500));
    expect(screen.queryByRole("status")).toBeNull();

    fireEvent.click(link());
    act(() => void vi.advanceTimersByTime(1900));
    expect(screen.queryByRole("status")).toBeNull();
    act(() => void vi.advanceTimersByTime(200));
    expect(screen.getByText(m.iphone.stuck)).toBeTruthy();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: m.iphone.copy })));
    expect(copy).toHaveBeenCalledWith(FORCED);
    expect(screen.getByRole("button", { name: m.iphone.copied })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: m.common.close }));
    expect(screen.queryByRole("status")).toBeNull();
  });
  it("shows the address itself when it cannot be copied", async () => {
    vi.useFakeTimers();
    copy.mockRejectedValue(new Error("no"));
    on(IPHONE, true);
    render(<FileLink url={FORCED}>كتاب</FileLink>);
    link().addEventListener("click", (e) => e.preventDefault());
    fireEvent.click(link());
    act(() => void vi.advanceTimersByTime(2100));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: m.iphone.copy })));
    expect(screen.getByText(FORCED)).toBeTruthy();
  });
});

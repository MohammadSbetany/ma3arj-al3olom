// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ErrorPage from "@/app/error";
import { Providers } from "@/components/providers";
import { ReportDialog } from "@/components/report-dialog";
import { SiteHeader } from "@/components/site-header";
import { ThemeToggle } from "@/components/theme-toggle";
import { Transcript } from "@/components/transcript";
import { m } from "@/lib/i18n";
import { router } from "../request";
import { calls, saved, serve, withPage } from "./helpers";

withPage();
const button = (name: string | RegExp) => screen.getByRole("button", { name });

describe("the return button", () => {
  /** Opens a tab at the given pages, one after the other. */
  async function open(...paths: string[]) {
    vi.resetModules();
    const { BackButton } = await import("@/components/back-button");
    const { canGoBack } = await import("@/lib/client/trail");
    router.pathname = paths[0];
    const view = render(<BackButton />);
    const go = (to: string, pop = false) => {
      window.history.replaceState(null, "", to);
      if (pop) window.dispatchEvent(new PopStateEvent("popstate"));
      router.pathname = to;
      view.rerender(<BackButton />);
    };
    paths.slice(1).forEach((p) => go(p));
    return { ...view, go, canGoBack };
  }
  beforeEach(() => sessionStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it("goes to the previous page of the app, in every browser", async () => {
    await open("/", "/science/nahw", "/learn/lesson/1");
    fireEvent.click(button(m.nav.back));
    expect(router.calls).toEqual(["back"]);
  });
  it("leads from a page opened directly to its section, or home", async () => {
    await open("/learn/lesson/1");
    const link = document.createElement("a");
    link.setAttribute("href", "/science/nahw?stage=2");
    link.dataset.up = "";
    document.body.append(link);
    fireEvent.click(button(m.nav.back));
    link.remove();
    fireEvent.click(button(m.nav.back));
    expect(router.calls).toEqual(["push /science/nahw?stage=2", "push /"]);
  });
  it("is hidden on the home page once everything was walked back", async () => {
    const { container, go, canGoBack } = await open("/", "/about");
    go("/", true);
    expect([canGoBack(), container.innerHTML]).toEqual([false, ""]);
    go("/about", true);
    go("/");
    // a link inside the page is not a step back
    go("/", true);
    go("/about");
    expect(JSON.parse(sessionStorage.getItem("maarij.trail")!)).toEqual(["/", "/about", "/", "/about"]);
  });
  it("remembers across a reload, but starts anew when coming from another site", async () => {
    const back = async (type: string, referrer: string, kept = '["/","/science/nahw"]') => {
      sessionStorage.setItem("maarij.trail", kept);
      Object.defineProperty(performance, "getEntriesByType", { configurable: true, value: () => [{ type }] });
      vi.spyOn(document, "referrer", "get").mockReturnValue(referrer);
      const { unmount, canGoBack } = await open("/learn/lesson/1");
      unmount();
      return canGoBack();
    };
    expect(await back("reload", "")).toBe(true);
    sessionStorage.setItem("maarij.trail", '["/","/learn/lesson/1"]');
    await open("/learn/lesson/1");
    fireEvent.click(button(m.nav.back));
    expect(router.calls).toEqual(["back"]);
    cleanup();
    expect(await back("navigate", `${location.origin}/science/nahw`)).toBe(true);
    expect(await back("navigate", "https://www.google.com/")).toBe(false);
    expect(await back("navigate", "")).toBe(false);
    expect(await back("reload", "", "{")).toBe(false);
    expect(await back("reload", "", "5")).toBe(false);
  });
});

describe("the header", () => {
  it("has the logo, search and login, and no bar of sections", () => {
    render(<SiteHeader user={null} />);
    expect(new Set(screen.getAllByRole("link").map((x) => x.getAttribute("href")))).toEqual(new Set(["/", "/kitab", "/search", "/login"]));
    expect(screen.getAllByRole("link", { name: m.pages.kitab.nav }).length).toBeGreaterThan(0);
    // the only bar is the phone row, and it holds one link: the source book
    expect([...document.querySelectorAll("nav a")].map((a) => a.getAttribute("href"))).toEqual(["/kitab"]);
  });
  it("leads a learner to the account", () => {
    render(<SiteHeader user={{ id: "1", name: null }} />);
    expect(screen.getByRole("link", { name: m.nav.account }).getAttribute("href")).toBe("/account");
  });
  it("switches the theme and remembers it, even without storage", () => {
    render(<ThemeToggle />);
    fireEvent.click(button(m.nav.theme));
    expect([document.documentElement.dataset.theme, localStorage.getItem("maarij.theme")]).toEqual(["dark", "dark"]);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("full"); });
    fireEvent.click(button(m.nav.theme));
    expect(document.documentElement.dataset.theme).toBe("light");
  });
});

it("an unexpected error offers another try", () => {
  const reset = vi.fn();
  render(<ErrorPage reset={reset} />);
  fireEvent.click(button(m.common.retry));
  expect(reset).toHaveBeenCalled();
});

describe("after signing in", () => {
  it("moves a guest's work into the account once", async () => {
    vi.resetModules();
    localStorage.setItem("maarij.guest", JSON.stringify({ enrolled: [7], lessons: { 1: { watched: [], position: 3, done: false, at: 1 } }, books: { 2: { last: 1, read: [], at: 1 } }, items: { 3: true }, choices: { 4: [1] } }));
    const { Providers: Fresh } = await import("@/components/providers");
    render(<Fresh signedIn>x</Fresh>);
    await waitFor(() => expect(router.calls).toContain("refresh"));
    expect(saved().map((e) => e.type)).toEqual(["enroll", "lesson", "book", "item", "choice"]);
    expect(JSON.parse(localStorage.getItem("maarij.guest")!).lessons).toEqual({});
  });
  it("sends what was saved offline when the network returns", async () => {
    localStorage.setItem("maarij.queue", JSON.stringify([{ type: "enroll", id: 9 }]));
    serve(() => Promise.reject(new Error("offline")));
    render(<Providers signedIn>x</Providers>);
    await waitFor(() => expect(saved()).toHaveLength(1));
    expect(JSON.parse(localStorage.getItem("maarij.queue")!)).toHaveLength(1);
    serve(() => Response.json({}));
    act(() => void window.dispatchEvent(new Event("online")));
    await waitFor(() => expect(localStorage.getItem("maarij.queue")).toBe("[]"));
  });
  it("does nothing for a guest", () => {
    render(<Providers signedIn={false}>x</Providers>);
    expect(calls).toHaveLength(0);
  });
});

describe("reporting a mistake", () => {
  it("sends the report, and says so when it fails", async () => {
    const user = userEvent.setup();
    render(<ReportDialog target={{ lessonId: 4 }} kinds={["broken_video", "other"]} />);
    await user.click(button(m.lesson.report));
    await user.selectOptions(screen.getByLabelText(m.report.kind), "other");
    await user.type(screen.getByLabelText(m.report.body), "شرح");
    serve(() => Response.json({}, { status: 500 }));
    await user.click(button(m.report.send));
    expect((await screen.findByRole("alert")).textContent).toBe(m.report.failed);
    serve(() => Response.json({}));
    await user.click(button(m.report.send));
    expect((await screen.findByRole("status")).textContent).toBe(m.report.sent);
    expect(calls.at(-1)).toEqual({ url: "/api/reports", body: { lessonId: 4, kind: "other", body: "شرح" } });
  });
  it("asks for no kind when there is only one, but wants some words", async () => {
    const user = userEvent.setup();
    render(<ReportDialog target={{}} kinds={["other"]} label="مشكلة" />);
    await user.click(button("مشكلة"));
    expect(screen.queryByLabelText(m.report.kind)).toBeNull();
    expect((screen.getByLabelText(m.report.body) as HTMLTextAreaElement).required).toBe(true);
    await user.type(screen.getByLabelText(m.report.body), "سؤال");
    serve(() => Response.json({}));
    await user.click(button(m.report.send));
    expect((await screen.findByRole("status")).textContent).toBe(m.report.sent);
    expect(calls.at(-1)).toEqual({ url: "/api/reports", body: { kind: "other", body: "سؤال" } });
  });
});

describe("the transcript", () => {
  const view = (time = 0, onSeek = vi.fn()) => ({ onSeek, ...render(<Transcript lessonId={1} time={time} onSeek={onSeek} />) });
  const segments = [0, 1, 2].map((n) => ({ s: n * 10, e: n * 10 + 10, t: `سطر ${n}` }));
  it("highlights the current line and stops following when scrolled", async () => {
    serve(() => Response.json({ source: "faqieh", segments }));
    const { container, rerender, onSeek } = view(12);
    await screen.findByText("سطر 1");
    expect(container.querySelector("[aria-current]")!.textContent).toContain("سطر 1");
    expect(screen.getByRole("link", { name: m.lesson.credit })).toBeTruthy();
    const box = container.querySelector(".overflow-y-auto")!;
    for (const scroll of [() => fireEvent.wheel(box), () => fireEvent.touchMove(box), () => fireEvent.keyDown(box, { key: "PageDown" })]) {
      scroll();
      fireEvent.click(button(m.lesson.backToNow));
      expect(screen.queryByRole("button", { name: m.lesson.backToNow })).toBeNull();
    }
    rerender(<Transcript lessonId={1} time={25} onSeek={onSeek} />);
    expect(container.querySelector("[aria-current]")!.textContent).toContain("سطر 2");
  });
  it("shows only the matching lines", async () => {
    serve((url) => (url.includes("q=") ? (url.includes(encodeURIComponent("خطأ")) ? Promise.reject(new Error("x")) : Response.json({ hits: [2] })) : Response.json({ source: "manual", segments })));
    view();
    const input = await screen.findByPlaceholderText(m.lesson.searchIn);
    expect(screen.queryByText(new RegExp(m.lesson.auto))).toBeNull();
    fireEvent.change(input, { target: { value: "سطر" } });
    await waitFor(() => expect(screen.queryByText("سطر 0")).toBeNull());
    expect(screen.getByText("سطر 2")).toBeTruthy();
    fireEvent.change(input, { target: { value: "خطأ" } });
    expect(await screen.findByText(m.lesson.noMatch)).toBeTruthy();
  });
  it("says when there is none, or it cannot be loaded", async () => {
    serve(() => Response.json({ source: "none", segments: [] }));
    const { unmount } = view();
    expect(await screen.findByText(m.lesson.noTranscript)).toBeTruthy();
    unmount();
    serve(() => Response.json({}, { status: 404 }));
    view();
    expect(await screen.findByText(m.common.error)).toBeTruthy();
  });
});

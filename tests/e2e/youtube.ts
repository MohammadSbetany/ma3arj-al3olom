import type { Page } from "@playwright/test";

/** A clock-driven stand-in for YouTube's player: no network, and time moves only as fast as we say. */
export async function fakeYouTube(page: Page, o: { error?: number } = {}) {
  await page.route("https://www.youtube.com/iframe_api", (r) => r.fulfill({
    contentType: "text/javascript",
    body: `(() => {
      class Player {
        constructor(el, o) {
          this.t = o.playerVars.start || 0; this.state = 2; this.o = o; window.fake = this;
          this.frame = document.createElement('iframe'); el.replaceWith(this.frame);
          this.iv = setInterval(() => { if (this.state === 1) this.t += 0.1; }, 100);
          setTimeout(() => { o.events.onReady({}); ${o.error ? `o.events.onError({ data: ${o.error} });` : ""} }, 20);
        }
        set(s) { this.state = s; this.o.events.onStateChange({ data: s }); }
        getCurrentTime() { return this.t; } getDuration() { return 300; } getPlaybackRate() { return 1; }
        seekTo(s) { this.t = s; } playVideo() { this.set(1); } pauseVideo() { if (this.state === 1) this.set(2); }
        destroy() { clearInterval(this.iv); this.frame.remove(); }
      }
      window.YT = { Player }; window.onYouTubeIframeAPIReady();
    })()`,
  }));
}
type Fake = { t: number; playVideo(): void; pauseVideo(): void; seekTo(s: number): void };
export const yt = (page: Page, fn: "play" | "pause" | "end") => page.evaluate((f) => {
  const p = (window as unknown as { fake: Fake }).fake;
  if (f === "play") p.playVideo();
  if (f === "pause") p.pauseVideo();
  if (f === "end") p.seekTo(295);
}, fn);
export const time = (page: Page) => page.evaluate(() => (window as unknown as { fake: Fake }).fake.t);

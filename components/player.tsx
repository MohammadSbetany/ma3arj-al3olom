"use client";
import { useEffect, useImperativeHandle, useRef, useState } from "react";
import { m } from "@/lib/i18n";
import { normalise, type Range } from "@/lib/progress/ranges";
import { SAMPLE_S, watchedStretch } from "@/lib/progress/rules";

type YTPlayer = {
  getCurrentTime(): number; getDuration(): number; getPlaybackRate(): number; seekTo(s: number, allow: boolean): void;
  playVideo(): void; pauseVideo(): void; destroy(): void;
};
type YTApi = { Player: new (el: HTMLElement, o: object) => YTPlayer };
declare global {
  interface Window { YT?: YTApi; onYouTubeIframeAPIReady?: () => void }
}

let api: Promise<YTApi> | null = null;
function loadApi(): Promise<YTApi> {
  return (api ??= new Promise((ok, no) => {
    if (window.YT?.Player) return ok(window.YT);
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.onerror = () => {
      api = null;
      no(new Error("youtube"));
    };
    window.onYouTubeIframeAPIReady = () => ok(window.YT!);
    document.head.append(s);
  }));
}

export type PlayerHandle = { seek(s: number): void; time(): number; duration(): number; restart(): void };
export type Sample = { time: number; duration: number; watched: Range[]; playing: boolean };

/**
 * YouTube's official player, nothing drawn over it, paused whenever the page is hidden (YouTube's rules, guide 8.3).
 * `onSample` fires every second while playing; newly watched stretches are gathered every 5 seconds.
 */
export function Player({ videoId, title, start, onSample, onSave, onError, ref }: {
  videoId: string; title: string; start: number; onSample: (s: Sample) => void; onSave: (s: Sample, leaving: boolean) => void;
  onError: (code: number) => void; ref: React.Ref<PlayerHandle>;
}) {
  const box = useRef<HTMLDivElement>(null);
  const player = useRef<YTPlayer | null>(null);
  const watched = useRef<Range[]>([]);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const cb = useRef({ onSample, onSave, onError });
  useEffect(() => {
    cb.current = { onSample, onSave, onError };
  });
  useImperativeHandle(ref, () => ({
    seek: (s) => {
      player.current?.seekTo(s, true);
      player.current?.playVideo();
    },
    time: () => player.current?.getCurrentTime() ?? start,
    duration: () => player.current?.getDuration() ?? 0,
    restart: () => {
      watched.current = [];
      if (!player.current?.getCurrentTime()) return;
      player.current.seekTo(0, true);
      player.current.pauseVideo();
    },
  }));

  useEffect(() => {
    let dead = false;
    let playing = false;
    watched.current = [];
    let mark = { t: start, at: 0 };
    let lastSave = performance.now();
    const frame = box.current!;
    const host = document.createElement("div");
    frame.append(host);

    const now = (): Sample => ({
      time: player.current?.getCurrentTime() ?? start, duration: player.current?.getDuration() ?? 0, watched: watched.current, playing,
    });
    const gather = () => {
      const p = player.current;
      if (!p || !mark.at) return;
      const t = p.getCurrentTime();
      const at = performance.now();
      const piece = watchedStretch(mark.t, t, (at - mark.at) / 1000, p.getPlaybackRate() || 1);
      if (piece) watched.current = normalise([...watched.current, piece]);
      mark = { t, at };
    };
    const save = (leaving = false) => {
      if (playing) gather();
      if (!player.current) return;
      lastSave = performance.now();
      cb.current.onSave(now(), leaving);
    };
    const tick = setInterval(() => {
      if (!playing) return;
      if (performance.now() - mark.at >= SAMPLE_S * 1000) gather();
      cb.current.onSample(now());
      if (performance.now() - lastSave >= 15_000) save();
    }, 1000);

    loadApi().then((YT) => {
      if (dead) return;
      const p = new YT.Player(host, {
        host: "https://www.youtube-nocookie.com", videoId, width: "100%", height: "100%",
        playerVars: { start, rel: 0, playsinline: 1, hl: "ar", cc_lang_pref: "ar", origin: location.origin },
        events: {
          onReady: () => {
            if (dead) return;
            player.current = p;
            document.querySelector<HTMLIFrameElement>("#player iframe")?.setAttribute("title", title);
            setReady(true);
          },
          onStateChange: (e: { data: number }) => {
            const was = playing;
            if (was) gather();
            playing = e.data === 1;
            mark = playing ? { t: p.getCurrentTime(), at: performance.now() } : { t: 0, at: 0 };
            if (was && !playing && e.data !== 3) save();
            if (player.current) cb.current.onSample(now());
          },
          onError: (e: { data: number }) => cb.current.onError(e.data),
        },
      });
    }).catch(() => !dead && setFailed(true));

    // no background or audio-only playback
    const hidden = () => {
      if (document.visibilityState !== "hidden") return;
      save(true);
      player.current?.pauseVideo();
    };
    const leave = () => save(true);
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", leave);
    return () => {
      save(true);
      dead = true;
      clearInterval(tick);
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", leave);
      player.current?.destroy();
      player.current = null;
      host.remove();
      frame.replaceChildren();
    };
    // start only matters when the video is first opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId]);

  return (
    <div className="relative aspect-video min-h-50 w-full overflow-hidden rounded-lg bg-black" aria-busy={!ready && !failed}>
      <div id="player" ref={box} className="absolute inset-0 [&>iframe]:size-full" />
      {failed && <p className="absolute inset-0 grid place-items-center p-6 text-center text-[#e7ecf2]">{m.lesson.broken}</p>}
    </div>
  );
}

"use client";
import { useEffect } from "react";

declare global {
  interface Window { umami?: { track(name: string): unknown } }
}

const MINUTE = 60_000;
/** A page left open on a desk stops counting; the longest lessons are shorter than this. */
const QUIET = 90;

/**
 * Counts visits with Umami: no cookies, no names, no search words, and nothing from who asks browsers not to be tracked.
 * Umami takes the time between the first and the last signal of a visit, so a lesson watched without a click would
 * count as nothing: while the page is in front, it sends a signal after one minute and then every five.
 */
export function Visits({ id, nonce }: { id: string; nonce?: string }) {
  useEffect(() => {
    let open = 0, quiet = 0;
    const active = () => { quiet = 0; };
    const signs = ["pointerdown", "keydown", "scroll"] as const;
    for (const s of signs) window.addEventListener(s, active, { passive: true });
    const tick = setInterval(() => {
      if (document.hidden || ++quiet > QUIET) return;
      open++;
      if (open === 1 || open % 5 === 0) window.umami?.track("الصفحة مفتوحة");
    }, MINUTE);
    return () => {
      clearInterval(tick);
      for (const s of signs) window.removeEventListener(s, active);
    };
  }, []);
  return (
    <script defer nonce={nonce} suppressHydrationWarning src="https://cloud.umami.is/script.js" data-website-id={id}
      data-exclude-search="true" data-exclude-hash="true" data-do-not-track="true" />
  );
}

"use client";
import { X } from "lucide-react";
import { useState } from "react";
import { useIphoneApp } from "@/lib/client/iphone-app";
import { mustDownload } from "@/lib/hrefs";
import { m } from "@/lib/i18n";

const WAIT = 2000;

/**
 * A link to a book's file. An app on the iPhone's home screen cannot download files, so there, and only there,
 * a file that has to be downloaded opens in Safari. Apple does not document that address form (x-safari-https):
 * when the page is still in front after two seconds, the learner is told what to do instead.
 */
export function FileLink({ url, newTab = true, className, children }: { url: string; newTab?: boolean; className?: string; children: React.ReactNode }) {
  const toSafari = useIphoneApp() && mustDownload(url);
  const [stuck, setStuck] = useState(false);
  const [copied, setCopied] = useState<boolean | null>(null);
  if (!toSafari) return <a href={url} {...(newTab && { target: "_blank", rel: "noopener" })} className={className}>{children}</a>;

  function watch() {
    let left = false;
    const leave = () => { left = true; };
    setStuck(false);
    setCopied(null);
    document.addEventListener("visibilitychange", leave);
    setTimeout(() => {
      document.removeEventListener("visibilitychange", leave);
      if (!left && !document.hidden) setStuck(true);
    }, WAIT);
  }
  const copy = () => Promise.resolve().then(() => navigator.clipboard.writeText(url)).then(() => setCopied(true), () => setCopied(false));

  return (
    <>
      <a href={`x-safari-${url}`} onClick={watch} className={className}>{children}</a>
      {stuck && (
        <div role="status" className="fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-50 mx-auto max-w-md rounded-lg border border-line bg-surface p-4 text-start text-base font-normal text-ink shadow-xl">
          <div className="flex items-start gap-2">
            <p className="flex-1">{m.iphone.stuck}</p>
            <button type="button" onClick={() => setStuck(false)} className="icon-btn -me-2 -mt-2" aria-label={m.common.close}><X className="size-5" /></button>
          </div>
          <button type="button" onClick={copy} className="btn-line mt-2">{copied ? m.iphone.copied : m.iphone.copy}</button>
          {copied === false && <p dir="ltr" className="mt-2 select-all break-all text-sm">{url}</p>}
        </div>
      )}
    </>
  );
}

/** How to keep a book that opens inside the iPhone app. Nothing anywhere else. */
export function SaveHint() {
  return useIphoneApp() ? <p className="mt-3 text-sm text-soft">{m.iphone.save}</p> : null;
}

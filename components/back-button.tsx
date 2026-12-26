"use client";
import { ArrowRight } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { canGoBack, subscribe, visit } from "@/lib/client/trail";
import { m } from "@/lib/i18n";

/** A lesson or book opened directly has no previous page, so the button leads to the stage it belongs to. */
const above = () => document.querySelector("a[data-up]")?.getAttribute("href") ?? "/";

/** Returns to the previous page of the app. */
export function BackButton() {
  const router = useRouter();
  const path = usePathname();
  const can = useSyncExternalStore(subscribe, canGoBack, () => false);
  useEffect(() => visit(path), [path]);
  if (path === "/" && !can) return null;
  return (
    <button type="button" className="icon-btn -ms-2" aria-label={m.nav.back} title={m.nav.back} onClick={() => (can ? router.back() : router.push(above()))}>
      <ArrowRight className="size-5" />
    </button>
  );
}

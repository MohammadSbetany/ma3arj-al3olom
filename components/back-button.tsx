"use client";
import { ArrowRight } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useSyncExternalStore } from "react";
import { m } from "@/lib/i18n";

type Nav = EventTarget & { canGoBack: boolean };
const nav = () => (window as unknown as { navigation?: Nav }).navigation;
const subscribe = (l: () => void) => {
  nav()?.addEventListener("currententrychange", l);
  return () => nav()?.removeEventListener("currententrychange", l);
};
// only pages of this site count, so the button never leaves the app
const canGoBack = () => nav()?.canGoBack ?? false;

/** Returns to the previous page. A page opened directly has none, so it goes home instead. */
export function BackButton() {
  const router = useRouter();
  const home = usePathname() === "/";
  const can = useSyncExternalStore(subscribe, canGoBack, () => false);
  if (home && !can) return null;
  return (
    <button type="button" className="icon-btn -ms-2" aria-label={m.nav.back} title={m.nav.back} onClick={() => (can ? router.back() : router.push("/"))}>
      <ArrowRight className="size-5" />
    </button>
  );
}

"use client";
import { Direction } from "radix-ui";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { flushQueue, forgetRecent, mergeGuest } from "@/lib/client/progress-store";

export function Providers({ signedIn, children }: { signedIn: boolean; children: React.ReactNode }) {
  const router = useRouter();
  useEffect(() => {
    if (!signedIn) return;
    // a guest's progress joins the account once, on the first page after signing in
    mergeGuest().then((moved) => moved && router.refresh());
    flushQueue();
    window.addEventListener("online", flushQueue);
    return () => {
      forgetRecent();
      window.removeEventListener("online", flushQueue);
    };
  }, [signedIn, router]);
  return <Direction.Provider dir="rtl">{children}</Direction.Provider>;
}

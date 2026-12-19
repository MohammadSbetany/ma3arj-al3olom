"use client";
import Link from "next/link";
import { Play } from "lucide-react";
import { useLast, type Last } from "@/lib/client/progress-store";
import { m } from "@/lib/i18n";

export function ContinueCard({ server }: { server: Last | null }) {
  const local = useLast();
  const last = server ?? local;
  if (!last) return null;
  return (
    <Link href={last.href} className="group flex items-center gap-4 rounded-lg border border-line bg-surface p-4 hover:border-blue sm:p-5">
      <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-saffron-wash text-saffron-ink"><Play className="size-5 fill-current" /></span>
      <span className="min-w-0">
        <span className="block text-sm text-soft">{m.home.continue}</span>
        <span className="line-clamp-2 font-semibold group-hover:text-blue"><bdi>{last.title}</bdi></span>
        {last.sub && <span className="block truncate text-sm text-soft"><bdi>{last.sub}</bdi></span>}
      </span>
    </Link>
  );
}

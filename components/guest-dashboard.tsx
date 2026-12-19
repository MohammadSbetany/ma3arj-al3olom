"use client";
import Link from "next/link";
import { m } from "@/lib/i18n";
import { ContinueCard } from "./continue-card";

export function GuestDashboard() {
  return (
    <div className="wrap max-w-2xl py-8">
      <h1 className="text-2xl font-bold">{m.dashboard.title}</h1>
      <p className="my-4">{m.dashboard.guest}</p>
      <ContinueCard server={null} />
      <div className="mt-5 flex gap-2"><Link href="/login" className="btn-main">{m.nav.login}</Link><Link href="/" className="btn-line">{m.dashboard.choose}</Link></div>
    </div>
  );
}

"use client";
import { m } from "@/lib/i18n";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div role="alert" className="wrap max-w-xl py-20">
      <h1 className="text-2xl font-bold">{m.common.error}</h1>
      <button type="button" onClick={reset} className="btn-main mt-6">{m.common.retry}</button>
    </div>
  );
}

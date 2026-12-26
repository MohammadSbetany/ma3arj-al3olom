import Link from "next/link";
import { m } from "@/lib/i18n";

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-line">
      <div className="wrap flex flex-wrap items-center gap-x-6 gap-y-1 py-6 text-sm text-soft">
        <p className="me-auto py-2">{m.footer.note}</p>
        <Link href="/about" className="flex min-h-11 items-center hover:text-blue">{m.footer.about}</Link>
      </div>
    </footer>
  );
}

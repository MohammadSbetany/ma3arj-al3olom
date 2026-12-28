import Link from "./link";
import { m } from "@/lib/i18n";

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-line">
      <div className="wrap flex flex-wrap items-center gap-x-6 gap-y-1 py-6 text-sm text-soft">
        <div className="me-auto grid gap-1 py-2">
          <p>{m.footer.note}</p>
          <p>{m.footer.mistakes}</p>
        </div>
        <Link href="/about" className="flex min-h-11 items-center hover:text-blue">{m.footer.about}</Link>
        <Link href="/privacy" className="flex min-h-11 items-center hover:text-blue">{m.footer.privacy}</Link>
      </div>
    </footer>
  );
}

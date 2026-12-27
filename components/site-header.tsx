import Link from "./link";
import { BookMarked, Search, UserRound } from "lucide-react";
import type { User } from "@/lib/auth";
import { m } from "@/lib/i18n";
import { BackButton } from "./back-button";
import { Logo } from "./stairs";
import { ThemeToggle } from "./theme-toggle";

export function SiteHeader({ user }: { user: User | null }) {
  return (
    <>
    <header className="sticky top-0 z-30 border-b border-line bg-surface">
      <div className="wrap flex h-16 items-center gap-2">
        <BackButton />
        <Link href="/" className="flex min-h-11 items-center gap-2.5 text-lg font-bold"><Logo />{m.app.name}</Link>
        <SourceLink className="btn-quiet ms-2 text-ink max-md:hidden" />
        <div className="ms-auto flex items-center">
          <Link href="/search" className="icon-btn" aria-label={m.nav.search}><Search className="size-5" /></Link>
          <ThemeToggle />
          {user ? (
            <Link href="/account" aria-label={user.name ?? m.nav.account} className="btn-quiet text-ink max-md:px-3"><UserRound className="size-5 text-soft" /><bdi className="max-w-28 truncate max-md:hidden">{user.name ?? m.nav.account}</bdi></Link>
          ) : (
            <>
              <Link href="/login" className="icon-btn md:hidden" aria-label={m.nav.login}><UserRound className="size-5" /></Link>
              <Link href="/login" className="btn-line ms-1 max-md:hidden">{m.nav.login}</Link>
            </>
          )}
        </div>
      </div>
    </header>
    {/* a phone has no room for it beside the icons; it scrolls away, so the readers' own bars stay right under the header */}
    <nav aria-label={m.pages.kitab.nav} className="border-b border-line bg-surface md:hidden"><div className="wrap"><SourceLink className="btn-quiet -ms-2 text-ink" /></div></nav>
    </>
  );
}

const SourceLink = ({ className }: { className: string }) => (
  <Link href="/kitab" className={className}><BookMarked className="size-5 text-soft" />{m.pages.kitab.nav}</Link>
);

import Link from "next/link";
import { Search, UserRound } from "lucide-react";
import type { User } from "@/lib/auth";
import { m } from "@/lib/i18n";
import { BackButton } from "./back-button";
import { Logo } from "./stairs";
import { ThemeToggle } from "./theme-toggle";

export function SiteHeader({ user }: { user: User | null }) {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface">
      <div className="wrap flex h-16 items-center gap-2">
        <BackButton />
        <Link href="/" className="flex min-h-11 items-center gap-2.5 text-lg font-bold"><Logo />{m.app.name}</Link>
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
  );
}

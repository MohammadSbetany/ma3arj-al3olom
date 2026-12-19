import Link from "next/link";
import { Menu, Search, UserRound } from "lucide-react";
import type { User } from "@/lib/auth";
import { m } from "@/lib/i18n";
import { MobileMenu } from "./mobile-menu";
import { Logo } from "./stairs";
import { ThemeToggle } from "./theme-toggle";

export function SiteHeader({ user }: { user: User | null }) {
  const links = [
    { href: "/", label: m.nav.sciences },
    { href: "/dashboard", label: m.nav.dashboard },
    ...(user ? [{ href: "/notes", label: m.nav.notes }, { href: "/assistant", label: m.nav.assistant }] : []),
    ...(user?.isAdmin ? [{ href: "/admin", label: m.nav.admin }] : []),
  ];
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface">
      <div className="wrap flex h-16 items-center gap-2">
        <Link href="/" className="me-4 flex min-h-11 items-center gap-2.5 text-lg font-bold"><Logo />{m.app.name}</Link>
        <nav aria-label={m.nav.main} className="hidden items-center md:flex">
          {links.map((l) => (
            <Link key={l.href} href={l.href} className="flex min-h-11 items-center rounded-md px-3 text-[0.95rem] text-soft hover:text-blue">{l.label}</Link>
          ))}
        </nav>
        <div className="ms-auto flex items-center">
          <Link href="/search" className="icon-btn" aria-label={m.nav.search}><Search className="size-5" /></Link>
          <ThemeToggle />
          {user ? (
            <Link href="/account" className="btn-quiet hidden text-ink md:inline-flex"><UserRound className="size-5 text-soft" /><bdi className="max-w-28 truncate">{user.name ?? m.nav.account}</bdi></Link>
          ) : (
            <Link href="/login" className="btn-line ms-1 hidden md:inline-flex">{m.nav.login}</Link>
          )}
          <MobileMenu links={[...links, user ? { href: "/account", label: m.nav.account } : { href: "/login", label: m.nav.login }]}><Menu className="size-5" /></MobileMenu>
        </div>
      </div>
    </header>
  );
}

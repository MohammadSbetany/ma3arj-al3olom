"use client";
import { DropdownMenu } from "radix-ui";
import Link from "next/link";
import { m } from "@/lib/i18n";

export function MobileMenu({ links, children }: { links: { href: string; label: string }[]; children: React.ReactNode }) {
  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger className="icon-btn md:hidden" aria-label={m.nav.menu}>{children}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={6} className="z-40 min-w-52 rounded-lg border border-line bg-surface p-1.5 shadow-lg">
          {links.map((l) => (
            <DropdownMenu.Item key={l.href} asChild>
              <Link href={l.href} className="flex min-h-11 items-center rounded-md px-3 outline-none data-highlighted:bg-blue-wash">{l.label}</Link>
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

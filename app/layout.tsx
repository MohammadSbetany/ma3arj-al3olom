import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { FirstName } from "@/components/first-name";
import { Providers } from "@/components/providers";
import { ReportsBar } from "@/components/reports-bar";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { Visits } from "@/components/visits";
import { getUser } from "@/lib/auth";
import { umamiId } from "@/lib/env";
import { m } from "@/lib/i18n";
import { openReports } from "@/lib/reports";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: m.app.name, template: `%s – ${m.app.name}` },
  description: m.app.tagline,
  applicationName: m.app.name,
  // the name under the icon on a phone's home screen
  appleWebApp: { title: m.app.name },
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#f6f8fa" }, { media: "(prefers-color-scheme: dark)", color: "#0d141d" }],
};

const theme = `try{var t=localStorage.getItem('maarij.theme');document.documentElement.dataset.theme=t||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light')}catch(e){document.documentElement.dataset.theme='light'}`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [user, h, reports] = await Promise.all([getUser(), headers(), openReports()]);
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning>
      <body className="flex min-h-dvh flex-col">
        <script nonce={h.get("x-nonce") ?? undefined} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: theme }} />
        <a href="#main" className="btn-main fixed start-4 top-2 z-50 -translate-y-20 focus:translate-y-0">{m.nav.skip}</a>
        <Providers signedIn={Boolean(user)}>
          <SiteHeader user={user} />
          <ReportsBar reports={reports} />
          <main id="main" className="flex-1">{user && !user.name ? <FirstName /> : children}</main>
          <SiteFooter />
        </Providers>
        {/* reports is null for everybody but the owner, whose own visits are not counted */}
        {umamiId && !reports && <Visits id={umamiId} nonce={h.get("x-nonce") ?? undefined} />}
      </body>
    </html>
  );
}

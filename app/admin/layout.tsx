import Link from "next/link";
import { notFound } from "next/navigation";
import { getUser } from "@/lib/auth";
import { m } from "@/lib/i18n";

const PAGES = [["", "overview"], ["/content", "content"], ["/sources", "sources"], ["/reports", "reports"], ["/unanswered", "unanswered"], ["/transcripts", "transcripts"]] as const;
export const metadata = { title: m.admin.title, robots: { index: false } };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  if (!(await getUser())?.isAdmin) notFound();
  return (
    <div className="wrap py-6">
      <h1 className="text-2xl font-bold">{m.admin.title}</h1>
      <nav aria-label={m.admin.title} className="-mx-2 mt-2 flex overflow-x-auto border-b border-line">
        {PAGES.map(([p, k]) => <Link key={k} href={`/admin${p}`} className="flex min-h-11 shrink-0 items-center px-3 text-soft hover:text-blue">{m.admin[k]}</Link>)}
      </nav>
      <div className="pt-6">{children}</div>
    </div>
  );
}

import Link from "@/components/link";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { canLogin } from "@/lib/env";
import { safeNext } from "@/lib/http";
import { Logo } from "@/components/stairs";
import { m } from "@/lib/i18n";

export const metadata = { title: m.login.title };

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string | string[]; failed?: string | string[] }> }) {
  const s = await searchParams;
  // an address given twice arrives as a list, and is read as none
  const next = safeNext(typeof s.next === "string" ? s.next : null);
  if (await getUser()) redirect(next);
  return (
    <div className="wrap max-w-md py-12">
      <Logo className="mb-5 size-14" />
      <h1 className="text-2xl font-bold">{m.login.title}</h1>
      <p className="mt-2 text-soft">{m.login.why}</p>
      {s.failed && <p role="alert" className="mt-4 text-red">{m.login.failed}</p>}
      {canLogin ? (
        <a href={`/auth/google?next=${encodeURIComponent(next)}`} className="btn-line mt-6 min-h-12 w-full text-base"><GoogleMark />{m.login.google}</a>
      ) : <p role="status" className="mt-6 rounded-md bg-saffron-wash p-4 text-saffron-ink">{m.login.off}</p>}
      <Link href="/" className="btn-quiet mt-3 w-full justify-center">{m.login.guest}</Link>
    </div>
  );
}

const GoogleMark = () => (
  <svg viewBox="0 0 48 48" className="size-5 shrink-0" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);

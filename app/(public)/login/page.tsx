import { redirect } from "next/navigation";
import { signInEmail, signInGoogle, signInLocal } from "@/app/actions";
import { getUser } from "@/lib/auth";
import { isLocalMode } from "@/lib/env";
import { m } from "@/lib/i18n";

export const metadata = { title: m.login.title };

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string; sent?: string; failed?: string }> }) {
  const s = await searchParams;
  if (await getUser()) redirect("/dashboard");
  const next = <input type="hidden" name="next" value={s.next ?? "/dashboard"} />;
  return (
    <div className="wrap max-w-md py-12">
      <h1 className="text-2xl font-bold">{isLocalMode ? m.login.localTitle : m.login.title}</h1>
      <p className="mt-2 text-soft">{isLocalMode ? m.login.localNote : m.login.why}</p>
      {s.failed && <p role="alert" className="mt-4 text-red">{m.login.failed}</p>}
      {s.sent ? <p role="status" className="mt-6 rounded-md bg-green-wash p-4 text-green">{m.login.sent}</p> : isLocalMode ? (
        <form action={signInLocal} className="mt-6 grid gap-3">
          {next}
          <label className="grid gap-1">{m.login.name}<input name="name" required minLength={2} maxLength={60} autoComplete="name" className="field" /></label>
          <button className="btn-main">{m.login.enter}</button>
        </form>
      ) : (
        <>
          <form action={signInGoogle} className="mt-6 grid">{next}<button className="btn-line">{m.login.google}</button></form>
          <form action={signInEmail} className="mt-6 grid gap-3 border-t border-line pt-6">
            {next}
            <label className="grid gap-1">{m.login.email}<input name="email" type="email" required dir="ltr" autoComplete="email" className="field" /></label>
            <button className="btn-main">{m.login.sendLink}</button>
          </form>
        </>
      )}
    </div>
  );
}

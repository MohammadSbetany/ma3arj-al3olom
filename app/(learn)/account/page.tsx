import { redirect } from "next/navigation";
import { deleteAccount, saveName, signOut } from "@/app/actions";
import { getUser } from "@/lib/auth";
import { m } from "@/lib/i18n";

export const metadata = { title: m.account.title };

export default async function Account() {
  const user = await getUser();
  if (!user) redirect("/login?next=/account");
  return (
    <div className="wrap max-w-xl py-8">
      <h1 className="text-2xl font-bold">{m.account.title}</h1>
      <form action={saveName} className="mt-5 flex items-end gap-2">
        <label className="grid flex-1 gap-1">{m.account.name}<input name="name" defaultValue={user.name ?? ""} maxLength={60} className="field" /></label>
        <button className="btn-line">{m.account.save}</button>
      </form>
      <div className="mt-5 flex flex-wrap gap-2">
        <a href="/api/account/export" className="btn-line">{m.account.export}</a>
        <form action={signOut}><button className="btn-line">{m.nav.logout}</button></form>
      </div>
      <form action={deleteAccount} className="mt-10 grid gap-3 border-t border-line pt-5">
        <h2 className="text-lg">{m.account.delete}</h2>
        <p className="text-soft">{m.account.deleteNote}</p>
        <label className="grid gap-1">{m.account.deleteConfirm}<input name="confirm" required autoComplete="off" className="field" /></label>
        <button className="btn w-fit border border-red text-red hover:bg-red-wash">{m.account.delete}</button>
      </form>
    </div>
  );
}

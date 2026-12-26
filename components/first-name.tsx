import { saveName, signOut } from "@/app/actions";
import { m } from "@/lib/i18n";

/** Shown in place of every page until a new learner has written a name. */
export function FirstName() {
  return (
    <div className="wrap max-w-md py-12">
      <h1 className="text-2xl font-bold">{m.login.welcome}</h1>
      <p className="mt-2 text-soft">{m.login.askName}</p>
      <form action={saveName} className="mt-6 grid gap-3">
        <label className="grid gap-1">{m.login.name}<input name="name" required minLength={2} maxLength={60} autoComplete="name" className="field" /></label>
        <button className="btn-main">{m.login.enter}</button>
      </form>
      <form action={signOut} className="mt-3"><button className="btn-quiet">{m.nav.logout}</button></form>
    </div>
  );
}

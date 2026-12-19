import { redirect } from "next/navigation";
import { NoteList } from "@/components/note-list";
import { getUser } from "@/lib/auth";
import { m } from "@/lib/i18n";
import { listNotes } from "@/lib/notes";

export const metadata = { title: m.notes.title };

export default async function Notes() {
  const user = await getUser();
  if (!user) redirect("/login?next=/notes");
  const notes = await listNotes(user.id);
  return (
    <div className="wrap max-w-3xl py-8">
      <h1 className="text-2xl font-bold">{m.notes.title}</h1>
      {notes.length ? <NoteList notes={notes} /> : <p className="mt-3 text-soft">{m.notes.empty}</p>}
    </div>
  );
}

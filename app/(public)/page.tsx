import { BookOpen } from "lucide-react";
import Link from "@/components/link";
import { AuthorIntro } from "@/components/author-text";
import { ContinueCard } from "@/components/continue-card";
import { Stairs } from "@/components/stairs";
import { getUser } from "@/lib/auth";
import { getHome, type HomeScience } from "@/lib/catalog";
import { enrolledProgress, type ScienceProgress } from "@/lib/enrolled";
import { count, fmt, m } from "@/lib/i18n";
import { lastPlace } from "@/lib/last";

export default async function Home() {
  const user = await getUser();
  const [roots, last, mine] = await Promise.all([
    getHome(),
    user ? lastPlace(user.id) : null,
    user ? enrolledProgress(user.id) : new Map<number, ScienceProgress>(),
  ]);
  if (!roots.length) return <p className="wrap py-16">{m.home.empty}</p>;
  return (
    <div className="wrap">
      <p className="mt-5 flex items-start gap-3 rounded-lg bg-saffron-wash px-4 py-3">
        <BookOpen className="mt-1 size-5 shrink-0 text-saffron-ink" aria-hidden="true" />
        <span>{m.home.readFirst} <Link href="/kitab" className="font-medium text-blue underline underline-offset-4">{m.home.readFirstBook}</Link>.</span>
      </p>
      <div className="grid items-center gap-x-12 gap-y-6 py-8 md:grid-cols-[1fr_22rem] md:py-12">
        <div>
          <h1 className="text-2xl font-bold sm:text-[2rem]">{m.app.tagline}</h1>
          <p className="mt-3 max-w-[60ch] text-soft">{m.app.description}</p>
        </div>
        <ContinueCard server={last} />
      </div>
      {roots.map((root) => (
        <section key={root.slug} aria-labelledby={root.slug} className="pb-10">
          <h2 id={root.slug} className="border-b-2 border-ink pb-2 text-xl font-bold">{root.title}</h2>
          {root.authorNote && <AuthorIntro title={root.title} text={root.authorNote} open={false} />}
          {root.fields.map((f) => (
            <div key={f.slug} id={f.slug} className="grid gap-x-8 gap-y-3 border-b border-line py-6 lg:grid-cols-[13rem_1fr]">
              <div>
                <h3 className="text-lg">{f.title}</h3>
                {f.soon && <p className="text-sm text-saffron-ink">{m.home.soon}</p>}
              </div>
              <ul className="-mx-3 grid sm:grid-cols-2 xl:grid-cols-3">
                {f.sciences.map((s) => <Science key={s.id} s={s} mine={mine.get(s.id)} />)}
              </ul>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

function Science({ s, mine }: { s: HomeScience; mine?: ScienceProgress }) {
  const steps = mine?.steps ?? Array<number | null>(Math.min(s.stages, 8)).fill(0);
  const body = (
    <>
      <span className="mt-1 flex w-12 shrink-0 justify-end"><Stairs steps={steps.slice(0, 8)} className="h-6 max-w-full" /></span>
      <span className="min-w-0">
        <span className="block font-medium group-hover:text-blue">{s.title}</span>
        <span className="block text-sm text-soft">
          {s.refs ? (mine?.total ? fmt(m.home.percent, { n: Math.round(mine.total * 100) }) : `${count(s.stages, "stage")}، ${count(s.refs, "ref")}`) : m.home.soon}
        </span>
      </span>
    </>
  );
  const cls = "flex min-h-14 items-start gap-3 rounded-lg p-3";
  return (
    <li>{s.refs ? <Link href={`/science/${s.slug}`} className={`${cls} group hover:bg-blue-wash`}>{body}</Link> : <div className={`${cls} opacity-75`}>{body}</div>}</li>
  );
}

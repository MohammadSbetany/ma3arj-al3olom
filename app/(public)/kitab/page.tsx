import { BookOpen, Download } from "lucide-react";
import Image from "next/image";
import { FileLink } from "@/components/file-link";
import { m } from "@/lib/i18n";

const t = m.pages.kitab;
export const metadata = { title: t.nav };

/** The full first edition, from the owner's copy. The author permits sharing it online. */
const ID = "1sC5SDaTnCFWxaB9QEt1hQ85O5pum6m7J";
/** Kept in the owner's Google Drive, so that its 17 MB never pass through our hosting. */
const READ = `https://drive.google.com/file/d/${ID}/view`;
const DOWNLOAD = `https://drive.google.com/uc?export=download&id=${ID}`;

export default function Page() {
  const outside = <span className="sr-only">({m.item.external})</span>;
  return (
    <div className="wrap max-w-4xl py-8">
      <div className="grid gap-x-10 gap-y-6 sm:grid-cols-[13rem_1fr]">
        <Image src="/kitab.webp" alt={t.cover} width={480} height={698} priority className="h-auto w-44 rounded-md border border-line sm:w-full" />
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl">{t.title}</h1>
          <p className="mt-1 text-lg text-soft">{t.subtitle}</p>
          <p className="mt-4 text-lg"><span className="text-soft">{t.by} </span><strong>{t.author}</strong></p>
          <p className="text-soft">{t.edition}</p>
          <div className="mt-5 flex flex-wrap gap-2">
            <a href={READ} target="_blank" rel="noopener" className="btn-main"><BookOpen className="size-5" />{t.read}{outside}</a>
            <FileLink url={DOWNLOAD} newTab={false} className="btn-line"><Download className="size-4" />{t.open}</FileLink>
          </div>
        </div>
      </div>
      <section aria-labelledby="what" className="mt-10 max-w-[75ch]">
        <h2 id="what" className="text-xl">{t.about}</h2>
        <div className="mt-3 grid gap-3 text-[1.05rem]">{t.body.map((p) => <p key={p}>{p}</p>)}</div>
        <h2 className="mt-8 text-xl">{t.parts}</h2>
        <ol className="mt-3 grid gap-3 text-[1.05rem]">{t.chapters.map((p) => <li key={p}>{p}</li>)}</ol>
        <p className="mt-6 text-sm text-soft">{t.source}</p>
      </section>
    </div>
  );
}

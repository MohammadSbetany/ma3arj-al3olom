"use client";
import Link from "next/link";
import { Tabs } from "radix-ui";
import { ArrowLeft, ArrowRight, Check, Circle, CircleCheck, ExternalLink } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LessonPage, LessonRow } from "@/lib/catalog";
import { beacon, setLast, useProgress, type Entry } from "@/lib/client/progress-store";
import { clock, fmt, m, num } from "@/lib/i18n";
import { union } from "@/lib/progress/ranges";
import { lessonDone, type Progress } from "@/lib/progress/rules";
import { AssistantPanel } from "./assistant-panel";
import { Player, type PlayerHandle, type Sample } from "./player";
import { ReportDialog } from "./report-dialog";
import { Transcript } from "./transcript";

export function LessonView({ data, signedIn, initial, startAt, aiReady }: { data: LessonPage; signedIn: boolean; initial: Progress; startAt: number | null; aiReady: boolean }) {
  const { lesson, resource, lessons, context } = data;
  const { progress, record } = useProgress(signedIn, initial);
  const saved = progress.lessons[lesson.id];
  const [time, setTime] = useState(0);
  const [error, setError] = useState<number | null>(lesson.available ? null : 100);
  const player = useRef<PlayerHandle>(null);
  const at = lessons.findIndex((l) => l.id === lesson.id);
  const next = lessons.slice(at + 1).find((l) => l.available);
  const prev = lessons.slice(0, Math.max(at, 0)).reverse().find((l) => l.available);

  useEffect(() => {
    setLast({ href: `/learn/lesson/${lesson.id}`, title: lesson.title, sub: resource.title });
    if (context) record({ type: "enroll", id: context.scienceId });
  }, [lesson.id, lesson.title, resource.title, context, record]);

  const entry = useCallback((s: Sample): Entry => {
    const watched = union(saved?.watched ?? [], s.watched);
    return { type: "lesson", id: lesson.id, position: Math.floor(s.time), watched, done: lessonDone(watched, s.duration), at: Date.now() };
  }, [lesson.id, saved?.watched]);

  const onSave = useCallback((s: Sample, leaving: boolean) => {
    if (!s.watched.length && !s.time) return;
    if (leaving) beacon(signedIn, entry(s));
    else record(entry(s));
  }, [entry, record, signedIn]);

  const onError = useCallback((code: number) => {
    if (![100, 101, 150].includes(code)) return;
    setError(code);
    void fetch("/api/reports", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "broken_video", lessonId: lesson.id, body: `YouTube error ${code}` }) }).catch(() => {});
  }, [lesson.id]);

  const toggleDone = () => {
    if (saved?.done) {
      // a lesson watched to its end would finish itself again at the next save, so it starts over
      const length = lesson.durationS || player.current?.duration();
      const over = !length || lessonDone(saved.watched, length);
      if (over) player.current?.restart();
      record({ type: "undo", id: lesson.id, position: over ? 0 : Math.floor(player.current?.time() ?? 0), watched: over ? [] : saved.watched, at: Date.now() });
    } else record({ type: "lesson", id: lesson.id, position: Math.floor(player.current?.time() ?? 0), watched: saved?.watched ?? [], done: true, at: Date.now() });
  };

  // a guest's place lives in the browser, so wait for it before choosing where the video starts
  const [start, setStart] = useState<number | null>(signedIn || startAt !== null ? (startAt ?? resumeAt(saved)) : null);
  const guestAt = resumeAt(saved);
  useEffect(() => {
    if (start !== null) return;
    const id = requestAnimationFrame(() => setStart(guestAt));
    return () => cancelAnimationFrame(id);
  }, [start, guestAt]);

  const seek = useCallback((s: number) => player.current?.seek(s), []);
  return (
    <div className="mx-auto grid w-full max-w-[90rem] gap-6 px-0 sm:px-6 sm:py-5 lg:grid-cols-[minmax(0,1fr)_26rem]">
      <div className="min-w-0">
        <div className="sticky top-16 z-20 bg-bg sm:static">
          {error ? (
            <div className="grid aspect-video place-items-center bg-sunken p-6 text-center sm:rounded-lg">
              <div>
                <p className="font-medium">{error === 100 ? m.lesson.gone : m.lesson.broken}</p>
                <a className="btn-line mt-3" href={`https://www.youtube.com/watch?v=${lesson.youtubeId}`} target="_blank" rel="noopener"><ExternalLink className="size-4" />{m.lesson.onYoutube}</a>
              </div>
            </div>
          ) : start === null ? <div className="aspect-video bg-black sm:rounded-lg" /> : (
            <Player ref={player} videoId={lesson.youtubeId} title={lesson.title} start={start} onSample={(s) => setTime(s.time)} onSave={onSave} onError={onError} />
          )}
        </div>
        <div className="px-4 pt-4 sm:px-0">
          {context && <Link data-up href={`/science/${context.scienceSlug}?stage=${context.stage}`} className="inline-flex min-h-8 items-center text-sm text-soft hover:text-blue">{context.scienceTitle}{context.stageTitle !== context.scienceTitle && `، ${context.stageTitle}`}</Link>}
          <h1 className="text-xl font-semibold"><bdi>{lesson.title}</bdi></h1>
          <p className="text-soft">{resource.title}{resource.person && `، ${resource.person}`}{lessons.length > 1 && `، ${fmt(m.lesson.lessonOf, { n: at + 1, m: lessons.length })}`}</p>
          {resource.linkNote && <p className="text-sm text-soft">{resource.linkNote}</p>}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" aria-pressed={Boolean(saved?.done)} onClick={toggleDone} title={saved?.done ? m.item.unmark : undefined} className={`btn-line ${saved?.done ? "border-green text-green" : ""}`}>
              {saved?.done ? <CircleCheck className="size-5" /> : <Check className="size-5" />}{saved?.done ? m.lesson.finished : m.lesson.finish}
            </button>
            {prev && <Link href={`/learn/lesson/${prev.id}`} className="btn-quiet"><ArrowRight className="size-4" />{m.lesson.prev}</Link>}
            {next && <Link href={`/learn/lesson/${next.id}`} className="btn-quiet">{m.lesson.next}<ArrowLeft className="size-4" /></Link>}
            <ReportDialog target={{ lessonId: lesson.id }} kinds={["broken_video", "text_error", "rights", "other"]} className="ms-auto" />
          </div>
        </div>
      </div>

      <Tabs.Root defaultValue={lessons.length > 1 ? "lessons" : "transcript"} className="flex min-w-0 flex-col px-4 sm:px-0 lg:sticky lg:top-20 lg:h-[calc(100dvh-6rem)]">
        <Tabs.List aria-label={lesson.title} className="flex gap-1 overflow-x-auto border-b border-line">
          {(["transcript", "lessons", "ask"] as const).filter((t) => t !== "lessons" || lessons.length > 1).map((t) => (
            <Tabs.Trigger key={t} value={t} className="min-h-12 shrink-0 border-b-2 border-transparent px-3 text-[0.95rem] text-soft hover:text-ink data-[state=active]:border-blue data-[state=active]:font-medium data-[state=active]:text-ink">{m.lesson[t]}</Tabs.Trigger>
          ))}
        </Tabs.List>
        <Tabs.Content value="transcript" className="min-h-0 flex-1"><Transcript lessonId={lesson.id} time={time} onSeek={seek} /></Tabs.Content>
        <Tabs.Content value="lessons" className="min-h-0 flex-1 overflow-y-auto"><LessonList lessons={lessons} current={lesson.id} progress={progress} /></Tabs.Content>
        <Tabs.Content value="ask" forceMount className="min-h-0 flex-1 data-[state=inactive]:hidden">
          {context ? <AssistantPanel signedIn={signedIn} ready={aiReady} mode={context.mode} topic={context.topicTitle} place={{ kind: "lesson", id: lesson.id, title: lesson.title }} position={() => Math.floor(player.current?.time() ?? 0)} /> : null}
        </Tabs.Content>
      </Tabs.Root>
    </div>
  );
}

/** A finished lesson starts over; an unfinished one resumes where it stopped. */
const resumeAt = (s?: { position: number; done: boolean }) => (s && !s.done ? s.position : 0);

function LessonList({ lessons, current, progress }: { lessons: LessonRow[]; current: number; progress: Progress }) {
  const active = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    const el = active.current;
    const box = el?.closest("[role=tabpanel]");
    if (el && box) box.scrollTop = el.offsetTop - box.clientHeight / 3;
  }, []);
  const rows = useMemo(() => lessons.map((l, i) => ({ ...l, n: i + 1 })), [lessons]);
  return (
    <ol className="relative py-2">
      {rows.map((l) => {
        const done = progress.lessons[l.id]?.done;
        return (
          <li key={l.id}>
            <Link ref={l.id === current ? active : undefined} href={`/learn/lesson/${l.id}`} aria-current={l.id === current ? "true" : undefined}
              className="flex min-h-12 items-center gap-3 rounded-md px-2 py-2 hover:bg-sunken aria-[current]:bg-blue-wash aria-[current]:font-medium">
              <span className="w-8 shrink-0 text-center text-sm text-soft">{done ? <CircleCheck className="mx-auto size-5 text-green" aria-label={m.item.done} /> : num(l.n)}</span>
              <span className={`min-w-0 flex-1 text-[0.95rem] ${l.available ? "" : "text-soft line-through"}`}><bdi>{l.title}</bdi></span>
              {l.durationS ? <span className="shrink-0 text-sm text-soft">{clock(l.durationS)}</span> : !l.available && <span className="shrink-0 text-sm text-soft">{m.lesson.unavailable}</span>}
              {l.id === current && <Circle className="size-2 shrink-0 fill-saffron text-saffron" aria-hidden="true" />}
            </Link>
          </li>
        );
      })}
    </ol>
  );
}

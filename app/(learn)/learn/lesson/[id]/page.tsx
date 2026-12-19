import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LessonView } from "@/components/lesson-view";
import { getUser } from "@/lib/auth";
import { getLesson } from "@/lib/catalog";
import { toId } from "@/lib/http";
import { loadProgress } from "@/lib/user-progress";
import { ai } from "@/lib/env";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ t?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const id = toId((await params).id);
  const d = id ? await getLesson(id, null) : null;
  return d ? { title: d.lesson.title } : {};
}

export default async function LessonPage({ params, searchParams }: Props) {
  const id = toId((await params).id);
  const t = Number((await searchParams).t);
  const user = await getUser();
  const data = id ? await getLesson(id, user?.id ?? null) : null;
  if (!data) notFound();
  const progress = await loadProgress(user?.id ?? null, data.context?.scienceId);
  return (
    <LessonView key={data.lesson.id} data={data} signedIn={Boolean(user)} initial={progress} aiReady={ai.anthropic}
      startAt={Number.isFinite(t) && t > 0 ? Math.floor(t) : null} />
  );
}

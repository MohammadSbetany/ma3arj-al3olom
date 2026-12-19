import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ScienceBoard } from "@/components/science-board";
import { getUser } from "@/lib/auth";
import { getScience } from "@/lib/catalog";
import { ai } from "@/lib/env";
import { loadProgress } from "@/lib/user-progress";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ stage?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const s = await getScience((await params).slug, null);
  return s ? { title: s.title } : {};
}

export default async function SciencePage({ params, searchParams }: Props) {
  const [{ slug }, { stage }, user] = await Promise.all([params, searchParams, getUser()]);
  const science = await getScience(slug, user?.id ?? null);
  if (!science) notFound();
  if (!science.stages.length) redirect(`/#${slug}`);
  const progress = await loadProgress(user?.id ?? null, science.id);
  const wanted = Number(stage);
  return (
    <ScienceBoard science={science} signedIn={Boolean(user)} aiReady={ai.anthropic} initial={progress}
      selected={science.stages.some((s) => s.number === wanted) ? wanted : null} />
  );
}

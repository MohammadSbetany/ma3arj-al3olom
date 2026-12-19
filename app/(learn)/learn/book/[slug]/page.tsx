import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BookView } from "@/components/book-view";
import { getUser } from "@/lib/auth";
import { getBook } from "@/lib/catalog";
import { ai } from "@/lib/env";
import { loadProgress } from "@/lib/user-progress";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ p?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const b = await getBook((await params).slug, null);
  return b ? { title: b.title } : {};
}

export default async function Book({ params, searchParams }: Props) {
  const user = await getUser();
  const book = await getBook((await params).slug, user?.id ?? null);
  if (!book) notFound();
  const p = Number((await searchParams).p);
  const progress = await loadProgress(user?.id ?? null, book.context?.scienceId);
  return <BookView key={book.id} book={book} signedIn={Boolean(user)} initial={progress} aiReady={ai.anthropic} openAt={Number.isInteger(p) && p > 0 ? p : null} />;
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BookView } from "@/components/book-view";
import { getUser } from "@/lib/auth";
import { getBook } from "@/lib/catalog";
import { ai } from "@/lib/env";
import { toId } from "@/lib/http";
import { loadProgress } from "@/lib/user-progress";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ p?: string; item?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const b = await getBook((await params).slug, null);
  return b ? { title: b.title } : {};
}

export default async function Book({ params, searchParams }: Props) {
  const user = await getUser();
  const { p: at, item } = await searchParams;
  const book = await getBook((await params).slug, user?.id ?? null, toId(item ?? ""));
  if (!book) notFound();
  const p = Number(at);
  const progress = await loadProgress(user?.id ?? null, book.context?.scienceId);
  return <BookView key={book.id} book={book} signedIn={Boolean(user)} initial={progress} aiReady={ai.anthropic} openAt={Number.isInteger(p) && p > 0 ? p : null} />;
}

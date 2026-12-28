import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { hostedBook } from "@/lib/books";
import { asService } from "@/lib/db";
import { allow, bad, clean, clientIp } from "@/lib/http";

export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  if (!allow(`pages:${await clientIp()}`, 600)) return bad(429, "slow_down");
  const { slug } = await params;
  const u = new URL(req.url).searchParams;
  const book = await hostedBook(slug, (await getUser())?.id ?? null);
  if (!book) return bad(404, "not_found");
  const label = clean(u.get("label") ?? "");
  if (label) {
    const [p] = await asService((q) => q<{ seq: number }>(
      "select seq from book_pages where resource_id = $1 and page_label = $2 and ($3::text is null or volume = $3) order by seq limit 1",
      [book.id, label.slice(0, 12), clean(u.get("volume") ?? "") || null]));
    return p ? NextResponse.json(p) : bad(404, "no_page");
  }
  const from = Math.min(1e6, Math.max(1, Number(u.get("from")) || 1));
  const pages = await asService((q) => q(
    `select seq, volume, page_label "label", body, footnotes, needs_review "review" from book_pages
     where resource_id = $1 and seq >= $2 and seq < $2 + 5 order by seq`, [book.id, Math.floor(from)]));
  return NextResponse.json({ pages });
}

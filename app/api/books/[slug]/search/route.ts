import { NextResponse } from "next/server";
import { getUser } from "@/lib/auth";
import { hostedBook } from "@/lib/books";
import { asService } from "@/lib/db";
import { allow, bad, clientIp } from "@/lib/http";

export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  if (!allow(`bs:${await clientIp()}`, 300)) return bad(429, "slow_down");
  const book = await hostedBook(decodeURIComponent((await params).slug), (await getUser())?.id ?? null);
  if (!book) return bad(404, "not_found");
  const text = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 100);
  if (text.length < 2) return NextResponse.json({ hits: [] });
  const hits = await asService((q) => q(
    `select seq, volume, page_label "label",
       substr(body, greatest(1, strpos(ar_norm(body), ar_norm($2)) - 60), 160) snippet
     from book_pages where resource_id = $1 and strpos(ar_norm(body), ar_norm($2)) > 0 order by seq limit 60`, [book.id, text]));
  return NextResponse.json({ hits });
}

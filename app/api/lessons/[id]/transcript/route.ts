import { NextResponse } from "next/server";
import { asService, asVisitor } from "@/lib/db";
import { getUser } from "@/lib/auth";
import { allow, bad, clean, clientIp, toId } from "@/lib/http";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = toId((await params).id);
  if (!id) return bad(404, "not_found");
  if (!allow(`tr:${await clientIp()}`, 600)) return bad(429, "slow_down");
  const user = await getUser();
  // visible to this visitor, and from a resource whose rights allow showing text
  const [l] = await asVisitor(user?.id ?? null, (q) =>
    q<{ text_from: string }>(`select l.text_from from lessons l join resources r on r.id = l.resource_id where l.id = $1
      and r.rights in ('public_domain','licensed','permission_granted','embed_only')`, [id]));
  if (!l) return bad(404, "not_found");
  const find = clean(new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 100);
  if (find) {
    const hits = await asService((q) => q<{ idx: number }>(
      `select n::int idx from (select row_number() over (order by idx) - 1 n, content from transcript_segments where lesson_id = $1) x
       where strpos(ar_norm(content), ar_norm($2)) > 0 order by n`, [id, find]));
    return NextResponse.json({ hits: hits.map((h) => h.idx) });
  }
  const segments = await asService((q) =>
    q<{ s: number; e: number; t: string }>("select start_s s, end_s e, content t from transcript_segments where lesson_id = $1 order by idx", [id]));
  return NextResponse.json({ source: l.text_from, segments });
}

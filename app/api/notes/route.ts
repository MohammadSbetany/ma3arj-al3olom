import { NextResponse } from "next/server";
import { z } from "zod";
import { getUser } from "@/lib/auth";
import { asVisitor } from "@/lib/db";
import { allow, bad, readJson, sameOrigin } from "@/lib/http";
import { listNotes } from "@/lib/notes";

const id = z.number().int().positive();
const New = z.object({
  lessonId: id.optional(), at: z.number().int().min(0).optional(), resourceId: id.optional(), page: z.number().int().min(1).optional(),
  quote: z.string().max(1000).optional(), body: z.string().max(10_000), bookmark: z.boolean().default(false),
}).refine((n) => n.lessonId || n.resourceId);

export async function GET(req: Request) {
  const user = await getUser();
  if (!user) return bad(401, "login");
  const u = new URL(req.url).searchParams;
  return NextResponse.json({ notes: await listNotes(user.id, { lessonId: Number(u.get("lesson")) || null, resourceId: Number(u.get("resource")) || null }) });
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return bad(403, "origin");
  const user = await getUser();
  if (!user) return bad(401, "login");
  if (!allow(`notes:${user.id}`, 60)) return bad(429, "slow_down");
  const n = await readJson(req, New);
  if (!n) return bad(400, "invalid");
  const [row] = await asVisitor(user.id, (q) => q<{ id: number }>(
    `insert into notes (user_id, lesson_id, at_s, resource_id, page_seq, quote, body, is_bookmark) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
    [user.id, n.lessonId ?? null, n.at ?? null, n.resourceId ?? null, n.page ?? null, n.quote ?? null, n.body.trim(), n.bookmark]));
  return NextResponse.json(row, { status: 201 });
}

export async function PATCH(req: Request) {
  if (!sameOrigin(req)) return bad(403, "origin");
  const user = await getUser();
  if (!user) return bad(401, "login");
  const n = await readJson(req, z.object({ id, body: z.string().max(10_000) }));
  if (!n) return bad(400, "invalid");
  const rows = await asVisitor(user.id, (q) => q("update notes set body = $2, updated_at = now() where id = $1 returning id", [n.id, n.body.trim()]));
  return rows.length ? NextResponse.json({ ok: true }) : bad(404, "not_found");
}

export async function DELETE(req: Request) {
  if (!sameOrigin(req)) return bad(403, "origin");
  const user = await getUser();
  if (!user) return bad(401, "login");
  const n = await readJson(req, z.object({ id }));
  if (!n) return bad(400, "invalid");
  const rows = await asVisitor(user.id, (q) => q("delete from notes where id = $1 returning id", [n.id]));
  return rows.length ? NextResponse.json({ ok: true }) : bad(404, "not_found");
}

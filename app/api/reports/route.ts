import { NextResponse } from "next/server";
import { z } from "zod";
import { getUser } from "@/lib/auth";
import { asService, asVisitor } from "@/lib/db";
import { allow, bad, clientIp, readJson, sameOrigin } from "@/lib/http";

const id = z.number().int().positive().optional();
const Body = z.object({
  kind: z.enum(["broken_video", "text_error", "rights", "other"]),
  lessonId: id, resourceId: id, body: z.string().max(2000).default(""),
});

export async function POST(req: Request) {
  if (!sameOrigin(req)) return bad(403, "origin");
  if (!allow(`report:${await clientIp()}`, 10)) return bad(429, "slow_down");
  const b = await readJson(req, Body);
  if (!b) return bad(400, "invalid");
  const user = await getUser();
  // a report may only point at things this visitor can see
  const ok = await asVisitor(user?.id ?? null, async (q) => {
    if (b.lessonId && !(await q("select 1 from lessons where id = $1", [b.lessonId])).length) return false;
    return !b.resourceId || (await q("select 1 from resources where id = $1", [b.resourceId])).length > 0;
  });
  if (!ok) return bad(404, "not_found");
  await asService((q) => q(
    `insert into reports (user_id, kind, lesson_id, resource_id, body)
     select $1, $2, $3, $4, $5 where not ($2 = 'broken_video' and exists
       (select 1 from reports where kind = 'broken_video' and lesson_id = $3 and resolved_at is null))`,
    [user?.id ?? null, b.kind, b.lessonId ?? null, b.resourceId ?? null, b.body.trim()]));
  return NextResponse.json({ ok: true }, { status: 201 });
}

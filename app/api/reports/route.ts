import { after, NextResponse } from "next/server";
import { z } from "zod";
import { getUser } from "@/lib/auth";
import { asService, asVisitor } from "@/lib/db";
import { allow, bad, clean, clientIp, readJson, sameOrigin, siteOrigin } from "@/lib/http";
import { mailReport } from "@/lib/mail";

/** Open reports kept at most, so that nobody can fill the database with them. */
const MAX_OPEN = 2000;
/** Guests are refused earlier: a flood of junk from them leaves this much room for learners with an account. */
const KEPT_FOR_ACCOUNTS = 500;
/** One account's reports in a day, counted by the report's own user_id, so that an account cannot use up that room either. */
const ACCOUNT_PER_DAY = 10;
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
  const saved = await asService(async (q) => {
    const room = user ? MAX_OPEN : MAX_OPEN - KEPT_FOR_ACCOUNTS;
    if ((await q("select 1 from reports where resolved_at is null limit $1", [room])).length === room) return null;
    if (user && (await q("select 1 from reports where user_id = $1 and created_at > now() - interval '1 day' limit $2", [user.id, ACCOUNT_PER_DAY])).length === ACCOUNT_PER_DAY) return null;
    return q<{ id: number }>(
      `insert into reports (user_id, kind, lesson_id, resource_id, body)
       select $1, $2, $3, $4, $5 where not ($2 = 'broken_video' and exists
         (select 1 from reports where kind = 'broken_video' and lesson_id = $3 and resolved_at is null)) returning id`,
      [user?.id ?? null, b.kind, b.lessonId ?? null, b.resourceId ?? null, clean(b.body).trim()]);
  });
  if (!saved) return bad(429, "slow_down");
  // a second report about the same broken video is not saved, so it sends nothing
  if (saved[0]) after(() => mailReport(saved[0].id, siteOrigin(req)));
  return NextResponse.json({ ok: true }, { status: 201 });
}

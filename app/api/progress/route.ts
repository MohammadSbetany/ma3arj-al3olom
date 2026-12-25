import { NextResponse } from "next/server";
import { z } from "zod";
import { getUser } from "@/lib/auth";
import { asVisitor } from "@/lib/db";
import { allow, bad, readJson, sameOrigin } from "@/lib/http";
import { saveBook, saveLesson, setChoice, setItem, undoLesson } from "@/lib/user-progress";

const id = z.number().int().positive();
const ranges = z.array(z.tuple([z.number().int().min(0).max(1e6), z.number().int().min(0).max(1e6)])).max(5000);
const at = z.number().min(0);
const Entry = z.discriminatedUnion("type", [
  z.object({ type: z.literal("lesson"), id, position: z.number().min(0).max(1e6), watched: ranges, done: z.boolean(), at }),
  z.object({ type: z.literal("undo"), id, position: z.number().min(0).max(1e6), watched: ranges, at }),
  z.object({ type: z.literal("book"), id, last: z.number().int().min(1).max(1e6), read: ranges, at }),
  z.object({ type: z.literal("item"), id, done: z.boolean() }),
  z.object({ type: z.literal("choice"), id, options: z.array(z.number().int().min(1).max(100)).max(20) }),
  z.object({ type: z.literal("enroll"), id }),
]);

/** One endpoint for live saves, sendBeacon on leaving, and a guest's merge after signing in. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return bad(403, "origin");
  const user = await getUser();
  if (!user) return bad(401, "login");
  if (!allow(`progress:${user.id}`, 240)) return bad(429, "slow_down");
  const body = await readJson(req, z.object({ entries: z.array(Entry).min(1).max(3000) }), 2_000_000);
  if (!body) return bad(400, "invalid");
  let saved = 0;
  for (const e of body.entries) {
    if (e.type === "lesson") saved += Number(await saveLesson(user.id, e.id, e));
    else if (e.type === "undo") saved += Number(await undoLesson(user.id, e.id, e));
    else if (e.type === "book") saved += Number(await saveBook(user.id, e.id, e));
    else
      saved += await asVisitor(user.id, async (q) => {
        if (e.type === "item") await setItem(q, user.id, e.id, e.done);
        else if (e.type === "choice") await setChoice(q, user.id, e.id, e.options);
        else
          await q(`insert into enrollments (user_id, science_id) select $1, id from sciences where id = $2
                   on conflict (user_id, science_id) do update set last_opened_at = now()`, [user.id, e.id]);
        return 1;
      });
  }
  return NextResponse.json({ saved });
}

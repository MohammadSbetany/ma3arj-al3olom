import { NextResponse } from "next/server";
import { z } from "zod";
import { getUser } from "@/lib/auth";
import { allow, bad, readJson, sameOrigin } from "@/lib/http";
import { saveEntries } from "@/lib/user-progress";

const id = z.number().int().positive();
// The player adds a stretch only after five seconds of playing without a jump, and stretches that touch become one, so a real lesson
// has a handful of them; the database keeps 200 at most (migration 0009) and the browser sends those plus this visit's.
const ranges = z.array(z.tuple([z.number().int().min(0).max(1e6), z.number().int().min(0).max(1e6)])).max(500);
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
  // a choice weighs as much as the options it carries, and a lesson or a book as much as its stretches
  const weight = (e: (typeof body.entries)[number]) => (e.type === "choice" ? e.options : e.type === "book" ? e.read : "watched" in e ? e.watched : []).length;
  const size = body.entries.reduce((n, e) => n + 1 + weight(e), 0);
  if (!allow(`entries:${user.id}`, 12_000, size)) return bad(429, "slow_down");
  return NextResponse.json({ saved: await saveEntries(user.id, body.entries) });
}

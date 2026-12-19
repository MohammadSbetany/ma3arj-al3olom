import { NextResponse } from "next/server";
import { z } from "zod";
import { getUser } from "@/lib/auth";
import { asService } from "@/lib/db";
import { bad, readJson, sameOrigin } from "@/lib/http";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return bad(403, "origin");
  const user = await getUser();
  if (!user) return bad(401, "login");
  const b = await readJson(req, z.object({ messageId: z.number().int().positive(), value: z.union([z.literal(1), z.literal(-1)]), note: z.string().max(1000).optional() }));
  if (!b) return bad(400, "invalid");
  const rows = await asService((q) => q(
    "update messages set feedback = $3, feedback_note = $4 where id = $1 and user_id = $2 and role = 'assistant' returning id", [b.messageId, user.id, b.value, b.note ?? null]));
  return rows.length ? NextResponse.json({ ok: true }) : bad(404, "not_found");
}

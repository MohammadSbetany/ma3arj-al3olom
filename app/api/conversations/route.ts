import { NextResponse } from "next/server";
import { z } from "zod";
import { getUser } from "@/lib/auth";
import { asVisitor } from "@/lib/db";
import { bad, readJson, sameOrigin } from "@/lib/http";

export async function DELETE(req: Request) {
  if (!sameOrigin(req)) return bad(403, "origin");
  const user = await getUser();
  if (!user) return bad(401, "login");
  const b = await readJson(req, z.object({ id: z.uuid() }));
  if (!b) return bad(400, "invalid");
  const rows = await asVisitor(user.id, (q) => q("delete from conversations where id = $1 returning id", [b.id]));
  return rows.length ? NextResponse.json({ ok: true }) : bad(404, "not_found");
}

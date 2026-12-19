import { getUser } from "@/lib/auth";
import { asVisitor } from "@/lib/db";
import { bad } from "@/lib/http";

const TABLES = ["profiles", "enrollments", "option_choices", "lesson_progress", "book_progress", "item_completions", "notes", "conversations", "messages", "daily_usage"];

export async function GET() {
  const user = await getUser();
  if (!user) return bad(401, "login");
  const data = await asVisitor(user.id, async (q) => {
    const out: Record<string, unknown> = {};
    for (const t of TABLES) out[t] = (await q<{ j: unknown }>(`select to_jsonb(t) j from ${t} t`)).map((r) => r.j);
    return out;
  });
  return new Response(JSON.stringify(data, null, 2), {
    headers: { "content-type": "application/json; charset=utf-8", "content-disposition": 'attachment; filename="ma3arj-data.json"' },
  });
}

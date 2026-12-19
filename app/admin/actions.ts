"use server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { asService } from "@/lib/db";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const int = (f: FormData, k: string) => {
  const n = Number(f.get(k));
  if (!Number.isInteger(n) || n < 1) throw new Error(`bad ${k}`);
  return n;
};
const RIGHTS = ["public_domain", "licensed", "permission_granted", "embed_only", "link_only", "unknown"];

/** Rights and publishing. Hosting a text needs a written reason; publishing needs a link or a lesson. */
export async function saveResource(f: FormData) {
  await requireAdmin();
  const id = int(f, "id");
  const rights = str(f, "rights");
  const note = str(f, "note").slice(0, 500);
  if (!RIGHTS.includes(rights)) throw new Error("bad rights");
  if (["public_domain", "licensed", "permission_granted"].includes(rights) && !note) return;
  const status = str(f, "publish") === "on" ? "published" : "reviewed";
  const url = str(f, "url");
  await asService(async (q) => {
    if (url) {
      const u = new URL(url);
      if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("bad link");
      await q(`insert into resource_links (resource_id, sort, host, url) select $1, coalesce(max(sort), 0) + 1, $2, $3 from resource_links where resource_id = $1`, [id, u.hostname, u.href]);
      await q("update resources set external_url = coalesce(external_url, $2) where id = $1", [id, u.href]);
    }
    await q(`update resources r set rights = $2::rights_status, rights_note = nullif($3, ''),
      status = case when $4 = 'published' and not exists (select 1 from resource_links where resource_id = r.id) and not exists (select 1 from lessons where resource_id = r.id)
        then r.status else $4::publish_status end where id = $1`, [id, rights, note, status]);
  });
  revalidatePath("/admin/content");
}

export async function embedArchive() {
  const u = await requireAdmin();
  await asService((q) => q(
    "update resources set rights = 'embed_only', rights_note = $1 where kind = 'book' and rights = 'unknown' and archive_org_id is not null",
    [`قارئ archive.org الرسمي، اعتمده ${u.name ?? "المدير"}`]));
  revalidatePath("/", "layout");
}

export async function setSchool(f: FormData) {
  await requireAdmin();
  await asService((q) => q("update madhhabs set enabled = $2 where slug = $1", [str(f, "slug"), str(f, "enabled") === "1"]));
  revalidatePath("/", "layout");
}

export async function setSource(f: FormData) {
  await requireAdmin();
  const id = int(f, "id");
  const by = str(f, "approved_by").slice(0, 120);
  const enable = str(f, "enabled") === "1";
  const topics = f.getAll("topic").map(Number).filter(Number.isInteger);
  if (enable && !by) return;
  await asService(async (q) => {
    await q("update trusted_sources set enabled = $2, approved_by = nullif($3, ''), approved_at = case when $2 then now() else approved_at end where id = $1", [id, enable, by]);
    await q("delete from trusted_source_topics where source_id = $1", [id]);
    // the database refuses any explain_only topic as well
    await q(`insert into trusted_source_topics (source_id, science_id) select $1, id from sciences where id = any($2::bigint[]) and is_topic and assistant_mode = 'topic'`, [id, topics]);
  });
  revalidatePath("/admin/sources");
}

export async function addSource(f: FormData) {
  await requireAdmin();
  const host = str(f, "host").toLowerCase();
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) || !str(f, "name")) return;
  await asService((q) => q("insert into trusted_sources (name, host, access) values ($1, $2, 'web') on conflict (host) do nothing", [str(f, "name").slice(0, 120), host]));
  revalidatePath("/admin/sources");
}

export async function resolveReport(f: FormData) {
  await requireAdmin();
  await asService((q) => q("update reports set resolved_at = now() where id = $1", [int(f, "id")]));
  revalidatePath("/admin/reports");
}

export async function correctLine(f: FormData) {
  await requireAdmin();
  const idx = Number(f.get("idx"));
  const text = str(f, "text");
  if (!text || !Number.isInteger(idx)) return;
  await asService((q) => q("update transcript_segments set content = $3, corrected = true where lesson_id = $1 and idx = $2", [int(f, "lesson"), idx, text.slice(0, 2000)]));
  revalidatePath("/admin/transcripts");
}

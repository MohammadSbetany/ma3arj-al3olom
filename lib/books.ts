import "server-only";
import { asVisitor } from "./db";
import { HOSTABLE } from "./catalog";

/** The only gate to stored book text: visible to this visitor AND hosting allowed by the owner. */
export async function hostedBook(slug: string, user: string | null): Promise<{ id: number; pdf_path: string | null } | null> {
  if (!/^[a-z0-9-]+$/.test(slug)) return null;
  const [r] = await asVisitor(user, (q) =>
    q<{ id: number; pdf_path: string | null }>(
      "select id, pdf_path from resources where slug = $1 and kind = 'book' and rights::text = any($2::text[])", [slug, HOSTABLE]));
  return r ?? null;
}

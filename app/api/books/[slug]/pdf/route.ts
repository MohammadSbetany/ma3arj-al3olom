import { getUser } from "@/lib/auth";
import { hostedBook } from "@/lib/books";
import { allow, bad, clientIp } from "@/lib/http";
import { signedUrl } from "@/lib/r2";

/** Streams a permitted PDF from private storage. The signed address itself never reaches the browser. */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  if (!allow(`pdf:${await clientIp()}`, 1500)) return bad(429, "slow_down");
  const book = await hostedBook(decodeURIComponent((await params).slug), (await getUser())?.id ?? null);
  if (!book?.pdf_path) return bad(404, "not_found");
  const range = req.headers.get("range");
  const r = await fetch(signedUrl(book.pdf_path), { headers: range ? { range } : {} });
  if (!r.ok) return bad(502, "storage");
  const h = new Headers({ "content-type": "application/pdf", "accept-ranges": "bytes", "cache-control": "private, max-age=300" });
  for (const k of ["content-length", "content-range"]) if (r.headers.get(k)) h.set(k, r.headers.get(k)!);
  return new Response(r.body, { status: r.status, headers: h });
}

import "server-only";
import { createHash, createHmac } from "node:crypto";

const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const hmac = (k: string | Buffer, s: string) => createHmac("sha256", k).update(s).digest();

/** Signed GET address for a private Cloudflare R2 object (AWS Signature v4), valid for a few minutes. */
export function signedUrl(key: string, seconds = 300, now = new Date()): string {
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET } = process.env;
  if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_BUCKET) throw new Error("R2 is not configured");
  const host = `${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;
  const path = `/${enc(R2_BUCKET)}/${key.split("/").map(enc).join("/")}`;
  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const scope = `${stamp.slice(0, 8)}/auto/s3/aws4_request`;
  const q = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${R2_ACCESS_KEY_ID}/${scope}`],
    ["X-Amz-Date", stamp],
    ["X-Amz-Expires", String(seconds)],
    ["X-Amz-SignedHeaders", "host"],
  ].map(([k, v]) => `${enc(k)}=${enc(v)}`).join("&");
  const canonical = `GET\n${path}\n${q}\nhost:${host}\n\nhost\nUNSIGNED-PAYLOAD`;
  const toSign = `AWS4-HMAC-SHA256\n${stamp}\n${scope}\n${createHash("sha256").update(canonical).digest("hex")}`;
  const k = hmac(hmac(hmac(hmac(`AWS4${R2_SECRET_ACCESS_KEY}`, stamp.slice(0, 8)), "auto"), "s3"), "aws4_request");
  return `https://${host}${path}?${q}&X-Amz-Signature=${createHmac("sha256", k).update(toSign).digest("hex")}`;
}

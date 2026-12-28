import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { google } from "./env";

const key = () => randomBytes(32).toString("base64url");

/** Google's login page, and the two secrets that prove the answer belongs to this browser. */
export function startGoogle(redirectUri: string) {
  const [state, verifier] = [key(), key()];
  const url = new URL(google.authUrl);
  url.search = new URLSearchParams({
    client_id: google.id, redirect_uri: redirectUri, response_type: "code", scope: "openid email", state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256", prompt: "select_account",
  }).toString();
  return { url: url.toString(), state, verifier };
}

const Claims = z.object({
  iss: z.enum(["https://accounts.google.com", "accounts.google.com"]), aud: z.string(), exp: z.number(), email: z.email(), email_verified: z.literal(true),
});

/** Exchanges the code for the learner's confirmed address, and the proof of it that Supabase asks for. Null when anything does not match. */
export async function finishGoogle(code: string, verifier: string, redirectUri: string): Promise<{ email: string; token: string; access?: string } | null> {
  try {
    const r = await fetch(google.tokenUrl, {
      method: "POST", signal: AbortSignal.timeout(15_000),
      body: new URLSearchParams({ code, client_id: google.id, client_secret: google.secret, redirect_uri: redirectUri, grant_type: "authorization_code", code_verifier: verifier }),
    });
    if (!r.ok) return null;
    const { id_token, access_token } = z.object({ id_token: z.string(), access_token: z.string().optional() }).parse(await r.json());
    // it comes straight from Google over HTTPS, so its signature needs no separate check
    const c = Claims.parse(JSON.parse(Buffer.from(id_token.split(".")[1], "base64url").toString()));
    return c.aud === google.id && c.exp * 1000 > Date.now() ? { email: c.email, token: id_token, access: access_token } : null;
  } catch {
    return null;
  }
}

/**
 * Two ways to run:
 *  - cloud: Supabase login and DATABASE_URL (the real deployment)
 *  - local: no accounts needed. A small Postgres runs inside the app (PGlite, folder .data/) with the same
 *    migrations, the same row policies and the same seed. Never available on a public host.
 */
export const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
export const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
export const hasSupabase = Boolean(supabaseUrl && supabaseAnonKey);
export const hasRemoteDb = Boolean(process.env.DATABASE_URL);
const onPublicHost = Boolean(process.env.VERCEL);

export const isLocalMode = !hasSupabase && !hasRemoteDb && !onPublicHost;

/**
 * Whether the x-forwarded-* headers are read. Vercel writes them itself, over whatever a visitor sent. Anywhere else nothing stands
 * in front of this server, so a visitor could write them: there the request's own address is used. Whoever runs the server behind
 * a proxy of their own that writes these headers says so with TRUST_FORWARDED=1; the browser tests do, to be many visitors.
 */
export const trustForwarded = onPublicHost || process.env.TRUST_FORWARDED === "1";

/** Google login. With these keys Google returns to this site, and its login page names this site; without them it goes through Supabase. */
export const google = {
  id: process.env.GOOGLE_CLIENT_ID || "",
  secret: process.env.GOOGLE_CLIENT_SECRET || "",
  // only the browser tests change these addresses, and never on the real site
  authUrl: (!onPublicHost && process.env.GOOGLE_AUTH_URL) || "https://accounts.google.com/o/oauth2/v2/auth",
  tokenUrl: (!onPublicHost && process.env.GOOGLE_TOKEN_URL) || "https://oauth2.googleapis.com/token",
};
export const hasGoogle = Boolean(google.id && google.secret);
export const canLogin = hasSupabase || (isLocalMode && hasGoogle);

/** Umami's number for this site: public, and used on the real site only, so that tests and trials are not counted. */
export const umamiId = process.env.VERCEL_ENV === "production" ? "a20517b0-ea71-403e-9d46-49204c7c1365" : "";

/**
 * Added to the Supabase session cookies. Only the server reads them, so no script in a page may: a script that got into a page could
 * otherwise take the learner's session away. On the real site they travel over https alone; a developer's own computer has only http.
 */
export const sessionCookie = { httpOnly: true, secure: onPublicHost } as const;

/** The local session. Renewed at every visit, so a device stays logged in; browsers allow 400 days at most. */
export const LOCAL_COOKIE = "maarij_local_user";
export const localCookie = { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 400 } as const;

export function assertConfigured() {
  if (isLocalMode || (hasSupabase && hasRemoteDb)) return;
  throw new Error(
    "Incomplete configuration: set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY and DATABASE_URL together (see SETUP.md).",
  );
}

// Stands in for Google login in browser tests.
import { createServer } from "node:http";

/** Google's side of the login: choose an account, then trade the code for a confirmed address. */
function google(u, raw, res) {
  const q = u.searchParams;
  if (u.pathname === "/google/auth") {
    res.setHeader("content-type", "text/html");
    const keep = ["redirect_uri", "state"].map((k) => `<input type="hidden" name="${k}" value="${q.get(k)}">`).join("");
    return res.end(`<form action="/google/pick">${keep}<input name="email" aria-label="email"><button>choose</button></form>`);
  }
  if (u.pathname === "/google/pick") {
    const to = new URL(q.get("redirect_uri"));
    to.search = new URLSearchParams({ state: q.get("state"), code: q.get("email") });
    return res.writeHead(302, { location: to.toString() }).end();
  }
  const claims = { iss: "https://accounts.google.com", aud: "test", exp: Date.now() / 1000 + 600, email: new URLSearchParams(raw).get("code"), email_verified: true };
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({ id_token: `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.x` }));
}

createServer((req, res) => {
  let raw = "";
  req.on("data", (d) => (raw += d));
  req.on("end", () => {
    const u = new URL(req.url, "http://fake");
    if (u.pathname.startsWith("/google/")) return google(u, raw, res);
    res.end("ok");
  });
}).listen(Number(process.env.FAKE_PORT));

// Stands in for api.anthropic.com and for Google login in browser tests. It reads our real requests and answers with fixed, fake content.
import { createServer } from "node:http";

const usage = { input_tokens: 100, output_tokens: 20, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
const msg = (model, content) => ({ id: "msg_1", type: "message", role: "assistant", model, content, stop_reason: "end_turn", stop_sequence: null, usage });
const text = (o) => [{ type: "text", text: JSON.stringify(o), citations: null }];

function reply(b) {
  const last = b.messages.at(-1).content;
  const user = typeof last === "string" ? last : last.map((x) => x.text ?? "").join("\n");
  const q = user.match(/<question>\n([\s\S]*?)\n<\/question>/)?.[1] ?? "";
  if (b.system.startsWith("You sort questions"))
    return text({ question: q, phrasings: [q], fatwa: q.includes("صليت"), unclear: false, asksRuling: q.includes("ما حكم"), distress: false, needsEvidence: false,
      scope: q.includes("الطقس") ? "not_islamic" : "on_topic", otherScience: null });
  if (b.system.startsWith("Score")) return text({ scores: [...user.matchAll(/<passage /g)].map(() => 3) });
  if (b.system.startsWith("You compare")) return text({ questionParts: [], passageParts: [], differences: ["قيد زائد"], match: "none", chunkId: null });
  if (b.system.startsWith("You check")) return text({ claims: [...user.matchAll(/<claim index="(\d+)"/g)].map((x) => ({ index: Number(x[1]), verdict: "supported", statesRuling: false, keepsConditions: true })), names: [], hadith: [], fatwa: false });
  const first = last.find((x) => x.type === "search_result");
  if (!first) return [{ type: "text", text: "لم أجد جوابًا موثقًا", citations: null }];
  return [
    { type: "text", text: "هذا جواب تجريبي طويل بما يكفي ليحتاج إلى استشهاد، وهو منقول من النص التجريبي المفتوح.", citations: [{ type: "search_result_location", source: first.source, title: first.title, cited_text: first.content[0].text, search_result_index: 0, start_block_index: 0, end_block_index: 1 }] },
    { type: "text", text: "\n\nوهذه فقرة تجريبية ثانية بلا أي مصدر، ولهذا يجب ألا تظهر للطالب في الجواب النهائي أبدًا.", citations: null },
  ];
}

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
    if (req.method !== "POST") return res.end("ok");
    const b = JSON.parse(raw);
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(msg(b.model, reply(b))));
  });
}).listen(Number(process.env.FAKE_PORT));

"""chunk and embed: text -> searchable passages (guide 7.5)."""
from __future__ import annotations

import hashlib
import os
import re
import time

import httpx

from .common import connect, need

MODEL = "gemini-embedding-2"
DIMS = 1536


def tokens(t: str) -> int:
    """Arabic runs at roughly one token for every three characters."""
    return max(1, round(len(t) / 3))


def chunk_segments(segs: list[tuple[float, float, str]], target=350, cap=500, max_s=120.0) -> list[dict]:
    """Whole segments only, 60-120 s each, one segment of overlap, exact start and end kept."""
    out, i = [], 0
    while i < len(segs):
        j, n = i, 0
        while j < len(segs):
            t = tokens(segs[j][2])
            if j > i and (n + t > cap or segs[j][1] - segs[i][0] > max_s):
                break
            n += t
            j += 1
            if n >= target and segs[j - 1][1] - segs[i][0] >= 60:
                break
        out.append({"start_s": segs[i][0], "end_s": segs[j - 1][1], "content": " ".join(s[2] for s in segs[i:j])})
        if j >= len(segs):
            break
        i = j - 1 if j - i > 1 else j
    return out


def chunk_pages(pages: list[dict], sections: list[tuple[int, str]], target=400, cap=600) -> list[dict]:
    """Split by section, then paragraph. Two sections are never joined. The first page is kept for citation."""
    starts = dict(sections)
    out: list[dict] = []
    cur: dict | None = None
    head = sections[0][1] if sections and sections[0][0] <= 1 else ""

    def flush():
        nonlocal cur
        if cur:
            out.append(cur)
        cur = None

    for p in pages:
        if p["seq"] in starts:
            flush()
            head = starts[p["seq"]]
        for para in [x.strip() for x in re.split(r"\n+", p["body"]) if x.strip()]:
            parts = [para]
            if tokens(para) > cap:
                parts, buf = [], ""
                for s in re.split(r"(?<=[.؟!؛:،])\s+", para):
                    if buf and tokens(buf + s) > target:
                        parts.append(buf)
                        buf = ""
                    buf = f"{buf} {s}".strip()
                parts.append(buf)
            for part in parts:
                if cur and tokens(cur["content"]) + tokens(part) > cap:
                    flush()
                if cur is None:
                    cur = {"seq_from": p["seq"], "seq_to": p["seq"], "page_label": p["page_label"],
                           "volume": p["volume"], "heading_path": head, "content": part}
                else:
                    cur["content"] += "\n" + part
                    cur["seq_to"] = p["seq"]
                if tokens(cur["content"]) >= target:
                    flush()
    flush()
    return out


def run_chunk() -> None:
    with connect() as db:
        made = 0
        for rid, title in db.execute("""select id, title from resources r where
                exists (select 1 from book_pages b where b.resource_id = r.id) or exists (select 1 from lessons l
                join transcript_segments t on t.lesson_id = l.id where l.resource_id = r.id)""").fetchall():
            rows = []
            for lid, ltitle in db.execute("select id, title from lessons where resource_id = %s", (rid,)).fetchall():
                segs = db.execute("select start_s, end_s, content from transcript_segments where lesson_id = %s order by idx",
                                  (lid,)).fetchall()
                rows += [{**c, "lesson_id": lid, "heading_path": ltitle} for c in chunk_segments(segs)]
            pages = [dict(zip(("seq", "volume", "page_label", "body"), r)) for r in db.execute(
                "select seq, volume, page_label, body from book_pages where resource_id = %s order by seq", (rid,)).fetchall()]
            if pages:
                sec = db.execute("""with recursive p as (select id, seq, title, sort from book_sections
                    where resource_id = %s and parent_id is null union all select s.id, s.seq, p.title || ' › ' || s.title, s.sort
                    from book_sections s join p on s.parent_id = p.id) select seq, title from p order by sort""", (rid,)).fetchall()
                rows += chunk_pages(pages, sec)
            hashes = []
            for c in rows:
                place = f"{c.get('lesson_id')}|{c.get('start_s')}|{c.get('seq_from')}"
                h = hashlib.sha256(f"{place}|{c['content']}".encode()).hexdigest()
                hashes.append(h)
                db.execute("""insert into chunks (resource_id, lesson_id, start_s, end_s, seq_from, seq_to, page_label, volume,
                              heading_path, content, content_hash) values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
                              on conflict (resource_id, content_hash) do update set heading_path = excluded.heading_path""",
                           (rid, c.get("lesson_id"), c.get("start_s"), c.get("end_s"), c.get("seq_from"), c.get("seq_to"),
                            c.get("page_label"), c.get("volume"), c.get("heading_path"), c["content"], h))
            db.execute("delete from chunks where resource_id = %s and not content_hash = any(%s)", (rid, hashes))
            db.commit()
            made += len(rows)
            print(f"{len(rows):6} {title}", flush=True)
    print("passages:", made)


def run_embed() -> None:
    key = need("GEMINI_API_KEY")
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:batchEmbedContents"
    with connect() as db, httpx.Client(timeout=120, headers={"x-goog-api-key": key}) as http:
        todo, size = db.execute("""select count(*), coalesce(sum(length(content)),0) from chunks
                                   where embedding is null or embedding_model is distinct from %s""", (MODEL,)).fetchone()
        cost = size / 3 / 1e6 * 0.20
        print(f"{todo} passages, about {size / 3 / 1e6:.2f}M tokens, about ${cost:.2f} at $0.20/M (check today's price)")
        if todo and os.environ.get("CONFIRM") != "yes":
            raise SystemExit("Nothing was sent. Run again with CONFIRM=yes to spend this amount.")
        done = 0
        while True:
            rows = db.execute("""select c.id, r.title, coalesce(c.heading_path,''), c.content from chunks c
                                 join resources r on r.id = c.resource_id
                                 where c.embedding is null or c.embedding_model is distinct from %s
                                 order by c.id limit 50""", (MODEL,)).fetchall()
            if not rows:
                break
            body = {"requests": [{"model": f"models/{MODEL}", "output_dimensionality": DIMS, "content": {"parts": [
                {"text": f"title: {t}{' › ' + h if h else ''} | text: {c}"}]}} for _, t, h, c in rows]}
            for attempt in range(6):
                r = http.post(url, json=body)
                if r.status_code not in (429, 500, 503):
                    break
                time.sleep(2 ** attempt * 2)
            r.raise_for_status()
            vec = [e["values"] for e in r.json()["embeddings"]]
            if len(vec) != len(rows) or any(len(v) != DIMS for v in vec):
                raise SystemExit("unexpected number or size of vectors; nothing from this batch was stored")
            with db.cursor() as cur:
                cur.executemany("update chunks set embedding = %s::halfvec, embedding_model = %s where id = %s",
                                [("[" + ",".join(f"{x:.6g}" for x in v) + "]", MODEL, row[0]) for v, row in zip(vec, rows)])
            db.commit()
            done += len(rows)
            print(done, "of", todo, flush=True)


def run_eval() -> None:
    """Retrieval check: is the expected source in the first 10 passages? (guide 10.9, first row)"""
    import yaml

    from .common import ROOT

    key = need("GEMINI_API_KEY")
    qs = [q for q in yaml.safe_load((ROOT / "evals/questions.yaml").read_text(encoding="utf-8"))["questions"]
          if q.get("expect_resource") and q.get("status") == "approved"]
    if not qs:
        raise SystemExit("evals/questions.yaml has no approved questions with expect_resource yet")
    hit = 0
    with connect() as db, httpx.Client(timeout=60, headers={"x-goog-api-key": key}) as http:
        for q in qs:
            r = http.post(f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:embedContent", json={
                "model": f"models/{MODEL}", "output_dimensionality": DIMS,
                "content": {"parts": [{"text": f"task: search result | query: {q['question']}"}]}})
            r.raise_for_status()
            vec = "[" + ",".join(map(str, r.json()["embedding"]["values"])) + "]"
            got = [x[0] for x in db.execute("""select r.slug from search_chunks(%s, %s::halfvec, null, null, 10) s
                join chunks c on c.id = s.chunk_id join resources r on r.id = c.resource_id order by s.score desc""",
                                            (q["question"], vec)).fetchall()]
            ok = q["expect_resource"] in got
            hit += ok
            print("ok  " if ok else "MISS", q["question"][:70])
    print(f"{hit}/{len(qs)} = {hit / len(qs):.0%} (required: 90%)")

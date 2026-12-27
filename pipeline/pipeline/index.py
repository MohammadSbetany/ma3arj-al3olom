"""chunk: text -> searchable passages (guide 7.5)."""
from __future__ import annotations

import hashlib
import re

from .common import connect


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

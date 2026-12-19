"""Transcripts from Faqieh's public API, matched by YouTube id only (guide 7.1).

Half of the documented rate limit, one request at a time, raw JSON cached.
Faqieh's terms don't mention storing transcripts: get their written permission before the public launch.
"""
from __future__ import annotations

from .common import Polite, connect


def run(only: str | None = None) -> None:
    api = Polite("https://faqieh.com/api/v1", 2.0, "faqieh")
    with connect() as db:
        rows = db.execute(
            """select r.id, r.slug, r.title, coalesce(p.name,''), r.youtube_playlist_id from resources r
               left join people p on p.id = r.speaker_id
               where r.kind in ('video_series','video') and (%s::text is null or r.slug = %s) order by r.id""",
            (only, only)).fetchall()
        report = []
        for rid, slug, title, speaker, playlist in rows:
            lessons = db.execute(
                "select id, youtube_id, title, faqieh_media_id from lessons where resource_id = %s order by number",
                (rid,)).fetchall()
            media = _by_playlist(api, title, speaker, playlist) if playlist else {}
            got = 0
            for lid, yt, ltitle, known in lessons:
                m = media.get(yt) or (None if known else _by_title(api, yt, ltitle))
                mid = known or (m and m["id"])
                if not mid or (m and m.get("has_transcript") is False):
                    continue
                db.execute("update lessons set faqieh_media_id = %s where id = %s", (mid, lid))
                if store(db, lid, segments(api, mid)):
                    got += 1
            if got:
                db.execute("""update resources set text_from = 'faqieh', text_source_ref = %s where id = %s""",
                           (playlist, rid))
            db.commit()
            report.append((title, speaker, len(lessons), got))
            print(f"{got:4}/{len(lessons):<4} {title} - {speaker}", flush=True)
    full = sum(1 for r in report if r[2] and r[2] == r[3])
    print(f"series: {len(report)}, complete: {full}, lessons with text: {sum(r[3] for r in report)}")


def _pages(api: Polite, path: str, q: dict, key: str, limit: int = 5):
    page = 1
    while page and page <= limit:
        d = api.get(path, q | {"page": page, "per_page": 100}, f"{key}-{page}")
        if not d:
            return
        yield from d["data"]
        page = (d.get("pagination") or {}).get("next_page")


def _by_playlist(api, title, speaker, playlist) -> dict:
    for q in (title, f"{title} {speaker}".strip()):
        for p in _pages(api, "/playlists", {"q": q}, f"pl-{abs(hash_(q))}"):
            if p.get("platform_id") == playlist:
                return {m["platform_id"]: m
                        for m in _pages(api, "/media", {"playlist_id": p["id"]}, f"media-{p['id']}", 50)}
    return {}


def _by_title(api, yt, title):
    for m in _pages(api, "/media", {"q": title[:120]}, f"mt-{yt}", 1):
        if m.get("platform_id") == yt:      # never on the title alone
            return m
    return None


def hash_(s: str) -> int:
    import zlib

    return zlib.crc32(s.encode())


def segments(api, mid: int) -> list[dict]:
    out, page = [], 1
    while page:
        d = api.get(f"/media/{mid}/transcripts/ar", {"per_page": 100, "page": page}, f"tr-{mid}-{page}")
        if not d:
            return []
        out += d["data"]["segments"]
        page = (d.get("pagination") or {}).get("next_page")
    return out


def store(db, lesson_id: int, segs: list[dict], source: str = "faqieh") -> int:
    """Re-import keeps every line an admin corrected."""
    rows = [(lesson_id, n, s["start_time"], s["end_time"], s["content"].strip())
            for n, s in enumerate(segs) if (s.get("content") or "").strip()]
    if not rows:
        return 0
    with db.cursor() as c:
        c.executemany(
            """insert into transcript_segments as t (lesson_id, idx, start_s, end_s, content)
               values (%s,%s,%s,%s,%s) on conflict (lesson_id, idx) do update
               set start_s = excluded.start_s, end_s = excluded.end_s, content = excluded.content
               where not t.corrected""", rows)
    db.execute("delete from transcript_segments where lesson_id = %s and idx > %s and not corrected",
               (lesson_id, rows[-1][1]))
    db.execute("update lessons set text_from = %s::text_source where id = %s", (source, lesson_id))
    return len(rows)

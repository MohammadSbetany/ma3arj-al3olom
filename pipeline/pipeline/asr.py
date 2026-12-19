"""Local transcripts made with `tafrigh`, for audio the owner is allowed to use (guide 7.2).

Put files named <youtube_id>.json or <youtube_id>.srt in content/source/transcripts/ and run `pipeline asr`.
This job never downloads anything from YouTube.
"""
from __future__ import annotations

import json
import re

from .common import CONTENT, connect
from .faqieh import store


def parse_srt(text: str) -> list[dict]:
    def t(x: str) -> float:
        h, m, s = x.replace(",", ".").split(":")
        return int(h) * 3600 + int(m) * 60 + float(s)

    out = []
    for block in re.split(r"\n\s*\n", text.strip()):
        m = re.search(r"([\d:,.]+)\s*-->\s*([\d:,.]+)[^\n]*\n(.+)", block, re.DOTALL)
        if m:
            out.append({"start_time": t(m[1]), "end_time": t(m[2]), "content": " ".join(m[3].split())})
    return out


def parse_json(text: str) -> list[dict]:
    d = json.loads(text)
    segs = d if isinstance(d, list) else d.get("segments", [])
    return [{"start_time": s.get("start_time", s.get("start")), "end_time": s.get("end_time", s.get("end")),
             "content": s.get("content", s.get("text", ""))} for s in segs]


def run() -> None:
    folder = CONTENT / "source" / "transcripts"
    files = sorted([*folder.glob("*.srt"), *folder.glob("*.json")])
    if not files:
        raise SystemExit(f"no transcripts in {folder}")
    with connect() as db:
        for f in files:
            ids = db.execute("select id from lessons where youtube_id = %s", (f.stem,)).fetchall()
            segs = (parse_srt if f.suffix == ".srt" else parse_json)(f.read_text(encoding="utf-8"))
            n = sum(store(db, i[0], segs, "asr") for i in ids)
            print(f.name, "->", n, "lines" if ids else "no lesson with this YouTube id")
        db.commit()

"""Loads the Quran text used to check quotations. Download "Simple Clean" (text with aya numbers) from
tanzil.net/download and save it as content/source/quran-simple-clean.txt. Tanzil's terms require leaving
the text unchanged and linking to tanzil.net; the app has no page for this now, so add the credit before a public launch."""
from __future__ import annotations

from .common import CONTENT, connect


def parse(text: str) -> list[tuple[int, int, str]]:
    rows = []
    for line in text.splitlines():
        p = line.split("|", 2)
        if len(p) == 3 and p[0].isdigit() and p[1].isdigit():
            rows.append((int(p[0]), int(p[1]), p[2].strip()))
    return rows


def run() -> None:
    f = CONTENT / "source" / "quran-simple-clean.txt"
    if not f.exists():
        raise SystemExit(__doc__)
    rows = parse(f.read_text(encoding="utf-8"))
    if len(rows) != 6236:
        raise SystemExit(f"expected 6236 ayat, found {len(rows)}; nothing was stored")
    with connect() as db, db.cursor() as c:
        c.execute("delete from quran_ayat")
        c.executemany("insert into quran_ayat (sura, aya, content) values (%s,%s,%s)", rows)
        db.commit()
    print("6236 ayat")

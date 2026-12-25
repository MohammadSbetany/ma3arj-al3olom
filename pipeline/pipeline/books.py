"""Book text (guide 7.3). Only books whose rights the owner has set to a hosting value are loaded.

`pipeline books scan`                      list candidates in the Shamela dataset for each visible book
`pipeline books load <slug> <file.json>`   load pages from a JSON file
`pipeline books shamela <slug> <book_id>`  load one book from Kandil7/Athar-Shamela4
`pipeline books ocr <slug> <file.pdf>`     read a PDF we may use with Gemini, page by page

JSON: {"sections":[{"title","seq","level"}], "pages":[{"seq","volume","page_label","body","footnotes"}]}
"""
from __future__ import annotations

import base64
import io
import json
import os
import re
import sys
from pathlib import Path

from .common import CACHE, connect, need

HOSTABLE = ("public_domain", "licensed", "permission_granted")
OCR_PROMPT = ("انسخ نص هذه الصفحة كما هو تماما، مع التشكيل وعلامات الترقيم، ولا تصحح شيئا ولا تكمل ناقصا. "
              "اكتب [غير واضح] مكان ما لا تتبينه. أعد JSON بالمفاتيح: page_label (الرقم المطبوع أو null)، "
              "body (المتن)، footnotes (الحواشي أو null).")


def _resource(db, slug: str) -> int:
    row = db.execute("select id, rights::text, title from resources where slug = %s", (slug,)).fetchone()
    if not row:
        raise SystemExit(f"no resource {slug}")
    if row[1] not in HOSTABLE:
        raise SystemExit(f"«{row[2]}»: rights = {row[1]}. The owner must first set a hosting right (SETUP.md, Owner tasks), "
                         "with proof in content/source/permissions.csv. Nothing was stored.")
    return row[0]


def store(db, slug: str, data: dict, source: str, ref: str | None) -> None:
    rid = _resource(db, slug)
    pages = data["pages"]
    if [p["seq"] for p in pages] != list(range(1, len(pages) + 1)):
        raise SystemExit("page seq must be 1..n without gaps")
    db.execute("delete from book_pages where resource_id = %s", (rid,))
    db.execute("delete from book_sections where resource_id = %s", (rid,))
    with db.cursor() as c:
        c.executemany("""insert into book_pages (resource_id, seq, volume, page_label, body, footnotes, needs_review)
                         values (%s,%s,%s,%s,%s,%s,%s)""",
                      [(rid, p["seq"], p.get("volume"), p.get("page_label"), p["body"], p.get("footnotes"),
                        p.get("needs_review", False)) for p in pages])
    stack: list[tuple[int, int]] = []
    for n, s in enumerate(data.get("sections", []), 1):
        level = s.get("level", 1)
        while stack and stack[-1][0] >= level:
            stack.pop()
        sid = db.execute("""insert into book_sections (resource_id, parent_id, title, seq, sort)
                            values (%s,%s,%s,%s,%s) returning id""",
                         (rid, stack[-1][1] if stack else None, s["title"], s["seq"], n)).fetchone()[0]
        stack.append((level, sid))
    db.execute("""update resources set text_from = %s::text_source, text_source_ref = %s, page_count = %s
                  where id = %s""", (source, ref, len(pages), rid))
    db.commit()
    print(f"{slug}: {len(pages)} pages, {len(data.get('sections', []))} headings")


def strip_html(t: str) -> str:
    t = re.sub(r"<br\s*/?>|</p>", "\n", t or "")
    return re.sub(r"<[^>]+>", "", t).strip()


def from_rows(rows: list[dict]) -> dict:
    """Dataset rows -> our shape. Field names are looked up defensively; a missing body stops the job."""
    def pick(r, *names):
        return next((r[n] for n in names if r.get(n) not in (None, "")), None)

    pages, sections = [], []
    for n, r in enumerate(rows, 1):
        body = pick(r, "content", "body", "text", "page_text")
        if body is None:
            raise SystemExit(f"row {n} has no text. Its fields are: {sorted(r)}")
        label = pick(r, "page_number", "page", "number")
        vol = pick(r, "volume", "part", "juz")
        pages.append({"seq": n, "volume": str(vol) if vol is not None else None,
                      "page_label": str(label) if label is not None else None,
                      "body": strip_html(body), "footnotes": strip_html(pick(r, "footnotes", "foot", "hint") or "") or None})
        head = pick(r, "section_title", "chapter", "title")
        if head and (not sections or sections[-1]["title"] != head):
            sections.append({"title": head, "seq": n, "level": int(r.get("level") or 1)})
    return {"pages": pages, "sections": sections}


def shamela(slug: str, book_id: str) -> None:
    with connect() as db:
        _resource(db, slug)
        try:
            from datasets import load_dataset
        except ImportError:
            raise SystemExit("run: uv sync --extra books") from None
        ds = load_dataset("Kandil7/Athar-Shamela4", split="train", streaming=True)
        rows = []
        for r in ds:
            if str(r.get("book_id")) == book_id:
                if r.get("is_hidden"):
                    raise SystemExit("this book is marked is_hidden in the dataset; it is skipped")
                rows.append(r)
            elif rows:
                break
        if not rows:
            raise SystemExit(f"book {book_id} was not found")
        store(db, slug, from_rows(rows), "shamela", book_id)


def scan() -> None:
    try:
        from datasets import load_dataset
    except ImportError:
        raise SystemExit("run: uv sync --extra books") from None
    with connect() as db:
        books = db.execute("""select r.slug, r.title, coalesce(p.name,''), ar_norm(r.title) from resources r
                              left join people p on p.id = r.author_id
                              where r.kind = 'book' and madhhab_on(r.madhhab)""").fetchall()
        seen: dict[str, tuple] = {}
        for r in load_dataset("Kandil7/Athar-Shamela4", split="train", streaming=True):
            b = str(r.get("book_id"))
            if b not in seen and not r.get("is_hidden"):
                seen[b] = (r.get("book_title") or r.get("title") or "", r.get("author") or r.get("author_name") or "")
        names = {k: db.execute("select ar_norm(%s)", (v[0],)).fetchone()[0] for k, v in seen.items()}
    out = CACHE / "shamela_candidates.csv"
    with out.open("w", encoding="utf-8-sig") as f:
        f.write("slug,title,author,book_id,shamela_title,shamela_author\n")
        for slug, title, author, norm in books:
            for b, n in names.items():
                if n and (n == norm or n.startswith(norm + " ")):
                    f.write(",".join(json.dumps(x, ensure_ascii=False) for x in (slug, title, author, b, *seen[b])) + "\n")
    print("wrote", out, "- check author AND edition before loading a book")


def ocr(slug: str, pdf: str) -> None:
    import httpx

    key, model = need("GEMINI_API_KEY"), os.environ.get("OCR_MODEL", "gemini-3.1-pro-preview")
    try:
        import pypdfium2
    except ImportError:
        raise SystemExit("run: uv sync --extra books") from None
    with connect() as db:
        _resource(db, slug)
    cache = CACHE / "ocr" / slug
    cache.mkdir(parents=True, exist_ok=True)
    doc = pypdfium2.PdfDocument(pdf)
    pages = []
    for n in range(len(doc)):
        f = cache / f"{n + 1:05}.json"
        if not f.exists():
            buf = io.BytesIO()
            doc[n].render(scale=300 / 72).to_pil().convert("L").save(buf, "PNG")
            r = httpx.post(f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                           headers={"x-goog-api-key": key}, timeout=180, json={
                               "contents": [{"parts": [{"text": OCR_PROMPT}, {"inline_data": {
                                   "mime_type": "image/png", "data": base64.b64encode(buf.getvalue()).decode()}}]}],
                               "generationConfig": {"response_mime_type": "application/json"}})
            r.raise_for_status()
            text = r.json()["candidates"][0]["content"]["parts"][-1]["text"]
            json.loads(text)
            f.write_text(text, encoding="utf-8")
            print("page", n + 1, "of", len(doc), flush=True)
        p = json.loads(f.read_text(encoding="utf-8"))
        # one engine only: every page waits for a human look
        pages.append({"seq": n + 1, "volume": None, "page_label": p.get("page_label"), "body": p["body"],
                      "footnotes": p.get("footnotes"), "needs_review": True})
    with connect() as db:
        store(db, slug, {"pages": pages}, "ocr", Path(pdf).name)


def run(args: list[str]) -> None:
    match args:
        case ["scan"]:
            scan()
        case ["load", slug, file]:
            with connect() as db:
                store(db, slug, json.loads(Path(file).read_text(encoding="utf-8")), "manual", Path(file).name)
        case ["shamela", slug, book]:
            shamela(slug, book)
        case ["ocr", slug, file]:
            ocr(slug, file)
        case _:
            print(__doc__, file=sys.stderr)
            raise SystemExit(2)

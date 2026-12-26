"""The jobs that talk to the database and to other services, with both imitated here."""
import json
import re
import sys
import types

import httpx
import pytest

from pipeline import __main__ as cli
from pipeline import asr, books, common, curriculum, faqieh, index, quran, youtube

T = "نص تجريبي"


class Db:
    """Answers each query with the rows of the first pattern it contains, and remembers everything."""

    def __init__(self, **rows):
        self.rows, self.log, self.commits, self._out = rows, [], 0, []

    def execute(self, sql, params=()):
        self.log.append((" ".join(sql.split()), params))
        self._out = next((r for k, r in self.rows.items() if k.replace("_", " ") in sql.replace("_", " ")), [])
        if callable(self._out):
            self._out = self._out(params)
        return self

    def executemany(self, sql, params):
        self.log.append((" ".join(sql.split()), list(params)))

    def fetchall(self):
        return list(self._out)

    def fetchone(self):
        return self._out[0] if self._out else None

    def commit(self):
        self.commits += 1

    def cursor(self):
        return self

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def did(self, text):
        return [p for s, p in self.log if text in s]


@pytest.fixture
def use(monkeypatch):
    def _use(module, db):
        monkeypatch.setattr(module, "connect", lambda: db)
        return db
    return _use


@pytest.fixture(autouse=True)
def quick(monkeypatch, tmp_path):
    monkeypatch.setattr("time.sleep", lambda _: None)
    monkeypatch.setattr(common, "CACHE", tmp_path / "cache")
    monkeypatch.setattr(books, "CACHE", tmp_path)


class Api:
    def __init__(self, answer):
        self.answer, self.asked = answer, []

    def get(self, path, params=None, key=None):
        self.asked.append((path, params))
        return self.answer(path, params or {})


# ---------- common ----------

def test_env_file_never_overrides_and_missing_keys_stop(monkeypatch, tmp_path):
    monkeypatch.setattr(common, "ROOT", tmp_path)
    common.load_env()
    (tmp_path / ".env.local").write_text("# c\nAA_ONE='1'\nAA_TWO=2\nAA_EMPTY=\n")
    monkeypatch.setenv("AA_TWO", "kept")
    monkeypatch.setenv("AA_ONE", "x")
    monkeypatch.delenv("AA_ONE")
    common.load_env()
    assert (common.need("AA_ONE"), common.need("AA_TWO")) == ("1", "kept")
    with pytest.raises(SystemExit, match="AA_EMPTY is not set"):
        common.need("AA_EMPTY")
    monkeypatch.delenv("AA_ONE")


def test_polite_waits_retries_and_caches():
    replies = [httpx.Response(429, headers={"Retry-After": "1"}), httpx.Response(500), httpx.Response(200, json={"a": 1}),
               httpx.Response(404)]
    api = common.Polite("https://x.test", 0.01, "t")
    api.c = httpx.Client(base_url="https://x.test", transport=httpx.MockTransport(lambda _: replies.pop(0)))
    assert api.get("/a", key="k") == {"a": 1}
    assert api.get("/a", key="k") == {"a": 1} and len(replies) == 1
    assert api.get("/b") is None
    api.c = httpx.Client(base_url="https://x.test", transport=httpx.MockTransport(lambda _: httpx.Response(503)))
    with pytest.raises(RuntimeError, match="gave up"):
        api.get("/c")


def test_youtube_file_is_optional(monkeypatch, tmp_path):
    monkeypatch.setattr(common, "YOUTUBE", tmp_path / "none.json")
    assert common.load_youtube() == {"playlists": {}, "videos": {}}


# ---------- command line ----------

def test_command_line(monkeypatch):
    monkeypatch.setattr(cli, "load_env", lambda: None)
    ran = []
    monkeypatch.setattr(faqieh, "run", lambda *a: ran.append(a))
    monkeypatch.setattr(sys, "argv", ["pipeline", "faqieh", "slug", "extra"])
    cli.main()
    assert ran == [("slug",)]
    monkeypatch.setattr(sys, "argv", ["pipeline"])
    with pytest.raises(SystemExit, match="validate"):
        cli.main()


# ---------- curriculum ----------

def test_seed_file_matches_content(monkeypatch, tmp_path):
    out = tmp_path / "seed.sql"
    monkeypatch.setattr(curriculum, "SEED", out)
    curriculum.run_seed()
    assert out.read_text(encoding="utf-8") == common.SEED.read_text(encoding="utf-8")


def test_import_runs_the_seed_and_counts(monkeypatch, tmp_path, use, capsys):
    monkeypatch.setattr(curriculum, "SEED", tmp_path / "seed.sql")
    db = use(curriculum, Db(count=[(3,)]))
    curriculum.run_import()
    assert db.commits == 1 and "rows before" in capsys.readouterr().out
    assert any("import_resource" in s for s, _ in db.log)


def test_validate_stops_on_an_error(monkeypatch):
    monkeypatch.setattr(curriculum, "load_sciences", list)
    monkeypatch.setattr(curriculum, "validate", lambda _: (["bad"], []))
    with pytest.raises(SystemExit, match="ERROR bad"):
        curriculum.run_validate()


def test_every_book_link_is_a_real_address():
    for d in common.load_sciences():
        for r in d["resources"]:
            urls = [x["url"] for x in r.get("links") or []]
            assert len(urls) == len(set(urls)), r["slug"]
            assert all(u.startswith("http") and " " not in u for u in urls), r["slug"]


def test_every_book_opens_as_a_file_unless_it_is_listed_for_review():
    """A link to a web page about the book is not the book; the few without a file are named in REVIEW.md."""
    part = (common.ROOT / "content/REVIEW.md").read_text().split("## كتب بلا ملف مباشر")[1].split("\n## ")[0]
    listed = set(re.findall(r"`([^`]+)`", part))
    is_file = re.compile(r"\.(pdf|rar|zip|docx?)$|^https?://(www\.)?saaid\.org/book/", re.IGNORECASE)
    pages = {r["slug"] for d in common.load_sciences() for r in d["resources"] if r["kind"] == "book"
             for x in r.get("links") or [] if not is_file.search(x["url"])}
    assert pages == listed


def test_each_volume_has_its_own_number():
    for d in common.load_sciences():
        for r in d["resources"]:
            links = r.get("links") or []
            if r["kind"] != "book" or len(links) < 2:
                continue
            names = [x["label"].split(":")[0].strip() for x in links]
            numbered = [n for n in names if re.fullmatch(r"(ج|مجلد|المجلد|الجزء) ?\d+", n)]
            if r["slug"] != "mjmwa-alftawa":  # its volumes are printed in several parts
                assert len(numbered) == len(set(numbered)), (r["slug"], names)
            assert "غلاف" not in " ".join(names), r["slug"]


# ---------- YouTube ----------

def test_youtube_keeps_order_and_marks_what_is_gone(monkeypatch, tmp_path):
    out = tmp_path / "y.json"
    old = {"playlists": {"P2": {"lessons": [{"id": "z", "title": "قديم"}]}}, "videos": {}}
    monkeypatch.setenv("YOUTUBE_API_KEY", "k")
    monkeypatch.setattr(youtube, "YOUTUBE", out)
    monkeypatch.setattr(youtube, "load_youtube", lambda: old)
    monkeypatch.setattr(youtube, "load_sciences", lambda: [{"resources": [
        {"youtube_playlist": "P1"}, {"youtube_playlist": "P2"}, {"youtube_videos": ["s"]}]}])

    def answer(path, q):
        if path == "/playlistItems":
            if q["playlistId"] == "P2":
                return None
            ids = ["c"] if q.get("pageToken") else ["b", "a", "b"]
            return {"items": [{"contentDetails": {"videoId": i}} for i in ids]} | ({} if q.get("pageToken") else {"nextPageToken": "n"})
        return {"items": [{"id": i, "snippet": {"title": i}, "contentDetails": {"duration": "PT1M"},
                           "status": {"privacyStatus": "private" if i == "c" else "public"}} for i in q["id"].split(",") if i != "z"]}

    monkeypatch.setattr(youtube, "Polite", lambda *_: Api(answer))
    youtube.run()
    d = json.loads(out.read_text(encoding="utf-8"))
    p1 = d["playlists"]["P1"]["lessons"]
    assert [(v["id"], v["available"]) for v in p1] == [("b", True), ("a", True), ("c", False)]
    assert p1[0]["duration_s"] == 60
    assert d["playlists"]["P2"]["lessons"] == [{"id": "z", "title": "قديم", "available": False}]
    assert "s" in d["videos"]
    assert youtube.seconds("bad") == 0


# ---------- transcripts ----------

def test_faqieh_matches_by_id_only(monkeypatch, use):
    db = use(faqieh, Db(**{"from resources r": [(1, "s", "سلسلة", "ملق", "PL"), (2, "v", "مقطع", "", None)],
                           "from lessons where resource_id": lambda p: [(10, "y1", T, None), (11, "y2", T, None)] if p == (1,) else [(12, "y3", T, None), (13, "y4", T, None)]}))

    def answer(path, q):
        if path == "/playlists":
            return {"data": [{"id": 5, "platform_id": "PL"}]} if " " in q["q"] else {"data": [{"id": 4, "platform_id": "other"}]}
        if path == "/media" and "playlist_id" in q:
            return {"data": [{"id": 100, "platform_id": "y1"}, {"id": 101, "platform_id": "y2", "has_transcript": False}]}
        if path == "/media":
            return {"data": [{"id": 102, "platform_id": "y3"}]}
        if q["page"] == 1:
            return {"data": {"segments": [{"start_time": 0, "end_time": 1, "content": " أ "}]}, "pagination": {"next_page": 2}}
        return {"data": {"segments": [{"start_time": 1, "end_time": 2, "content": ""}]}}

    api = Api(answer)
    monkeypatch.setattr(faqieh, "Polite", lambda *_: api)
    faqieh.run()
    assert [p for p in db.did("set faqieh_media_id")] == [(100, 10), (102, 12)]
    assert db.did("insert into transcript_segments")[0] == [(10, 0, 0, 1, "أ")]
    assert "not t.corrected" in next(s for s, _ in db.log if "insert into transcript_segments" in s)
    assert faqieh.segments(Api(lambda *_: None), 1) == []
    assert faqieh.store(db, 1, []) == 0


def test_local_transcripts(monkeypatch, tmp_path, use):
    monkeypatch.setattr(asr, "CONTENT", tmp_path)
    with pytest.raises(SystemExit, match="no transcripts"):
        asr.run()
    folder = tmp_path / "source" / "transcripts"
    folder.mkdir(parents=True)
    (folder / "y1.srt").write_text("1\n00:00:01,000 --> 00:00:02,000\nأ\n", encoding="utf-8")
    (folder / "y2.json").write_text(json.dumps({"segments": [{"start": 1, "end": 2, "text": "ب"}]}), encoding="utf-8")
    db = use(asr, Db(**{"where youtube_id": lambda p: [(7,)] if p == ("y1",) else []}))
    asr.run()
    assert db.did("insert into transcript_segments") == [[(7, 0, 1.0, 2.0, "أ")]] and db.commits == 1
    assert asr.parse_json('[{"start_time":1,"end_time":2,"content":"x"}]')[0]["content"] == "x"


def test_quran_needs_the_whole_file(monkeypatch, tmp_path, use):
    monkeypatch.setattr(quran, "CONTENT", tmp_path)
    db = use(quran, Db())
    with pytest.raises(SystemExit, match="tanzil"):
        quran.run()
    f = tmp_path / "source" / "quran-simple-clean.txt"
    f.parent.mkdir()
    f.write_text("1|1|x\n")
    with pytest.raises(SystemExit, match="found 1"):
        quran.run()
    assert not db.log
    f.write_text("1|1|x\n" * 6236)
    quran.run()
    assert len(db.did("insert into quran_ayat")[0]) == 6236


# ---------- books ----------

PAGES = {"pages": [{"seq": 1, "body": "أ"}, {"seq": 2, "body": "ب"}],
         "sections": [{"title": "باب", "seq": 1}, {"title": "فصل", "seq": 2, "level": 2}, {"title": "باب ثان", "seq": 2}]}


def hosted(**more):
    ids = iter(range(50, 60))
    return Db(**{"select id, rights": [(1, "public_domain", T)], "insert into book sections": lambda _: [(next(ids),)], **more})


def test_a_book_is_stored_with_its_headings(tmp_path, use):
    f = tmp_path / "b.json"
    f.write_text(json.dumps(PAGES), encoding="utf-8")
    db = use(books, hosted())
    books.run(["load", "slug", str(f)])
    assert [p[1] for p in db.did("insert into book_sections")] == [None, 50, None]
    assert db.did("update resources set text_from")[0] == ("manual", "b.json", 2, 1)


@pytest.mark.parametrize("db, data, message", [
    (Db(), PAGES, "no resource"),
    (Db(**{"select id, rights": [(1, "unknown", T)]}), PAGES, "Nothing was stored"),
    (hosted(), {"pages": [{"seq": 2, "body": "x"}]}, "without gaps"),
])
def test_a_book_without_permission_or_with_gaps_is_refused(db, data, message):
    with pytest.raises(SystemExit, match=message):
        books.store(db, "slug", data, "manual", None)
    assert not db.did("insert into") and not db.commits


def test_books_command_and_rows():
    with pytest.raises(SystemExit):
        books.run([])
    with pytest.raises(SystemExit, match="row 1 has no text"):
        books.from_rows([{"other": 1}])


def dataset(monkeypatch, rows):
    monkeypatch.setitem(sys.modules, "datasets", types.SimpleNamespace(load_dataset=lambda *_, **__: iter(rows)))


def test_shamela(monkeypatch, use):
    db = use(books, hosted())
    row = {"book_id": 5, "content": "<p>أ</p>", "page_number": 1}
    dataset(monkeypatch, [{"book_id": 4}, row, {"book_id": 6}])
    books.run(["shamela", "slug", "5"])
    assert db.did("insert into book_pages")[0][0][4] == "أ"
    dataset(monkeypatch, [])
    with pytest.raises(SystemExit, match="not found"):
        books.shamela("slug", "5")
    dataset(monkeypatch, [row | {"is_hidden": True}])
    with pytest.raises(SystemExit, match="is_hidden"):
        books.shamela("slug", "5")
    monkeypatch.setitem(sys.modules, "datasets", None)
    for job in (lambda: books.shamela("slug", "5"), books.scan):
        with pytest.raises(SystemExit, match="--extra books"):
            job()


def test_scan_lists_candidates(monkeypatch, tmp_path, use):
    use(books, Db(**{"from resources r": [("slug", "الكتاب", "مؤلف", "كتاب")], "select ar norm(%s)": lambda p: [(p[0],)]}))
    dataset(monkeypatch, [{"book_id": 1, "title": "كتاب كبير", "author": "م"}, {"book_id": 2, "title": "غيره"}])
    books.run(["scan"])
    lines = (tmp_path / "shamela_candidates.csv").read_text(encoding="utf-8-sig").splitlines()
    assert len(lines) == 2 and "كتاب كبير" in lines[1]


def test_ocr_reads_each_page_once_and_waits_for_review(monkeypatch, use):
    class Image:
        def render(self, **_): return self
        def to_pil(self): return self
        def convert(self, _): return self
        def save(self, buf, _): buf.write(b"png")

    monkeypatch.setenv("GEMINI_API_KEY", "k")
    monkeypatch.setitem(sys.modules, "pypdfium2", types.SimpleNamespace(PdfDocument=lambda _: [Image(), Image()]))
    sent = []

    def post(url, **kw):
        sent.append(kw)
        text = json.dumps({"page_label": "٥", "body": T, "footnotes": None})
        return httpx.Response(200, json={"candidates": [{"content": {"parts": [{"text": text}]}}]}, request=httpx.Request("POST", url))

    monkeypatch.setattr(httpx, "post", post)
    db = use(books, hosted())
    books.run(["ocr", "slug", "/x/b.pdf"])
    books.ocr("slug", "/x/b.pdf")
    assert len(sent) == 2
    assert all(row[6] is True for row in db.did("insert into book_pages")[0])
    monkeypatch.setitem(sys.modules, "pypdfium2", None)
    with pytest.raises(SystemExit, match="--extra books"):
        books.ocr("slug", "/x/b.pdf")


# ---------- search index ----------

def test_chunk_joins_lessons_and_pages(use):
    db = use(index, Db(**{"select id, title from resources": [(1, "كتاب")], "select id, title from lessons": [(9, "درس")],
                          "from transcript segments where": [(0.0, 5.0, "أ")], "from book pages where": [(1, None, "7", "ب")],
                          "with recursive": [(1, "باب")]}))
    index.run_chunk()
    rows = db.did("insert into chunks")
    assert [(r[1], r[4], r[8]) for r in rows] == [(9, None, "درس"), (None, 1, "باب")]
    assert len(db.did("delete from chunks")[0][1]) == 2


REAL_CLIENT = httpx.Client


def client(monkeypatch, replies):
    monkeypatch.setattr(index.httpx, "Client", lambda **kw: REAL_CLIENT(transport=httpx.MockTransport(lambda _: replies.pop(0) if len(replies) > 1 else replies[0])))


def test_embed_asks_before_spending(monkeypatch, use):
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    monkeypatch.delenv("CONFIRM", raising=False)
    batches = [[(1, "كتاب", "باب", "نص")]]
    db = use(index, Db(**{"select count(*)": [(1, 30)], "select c.id": lambda _: batches.pop(0) if batches else []}))
    with pytest.raises(SystemExit, match="Nothing was sent"):
        index.run_embed()
    monkeypatch.setenv("CONFIRM", "yes")
    good = httpx.Response(200, json={"embeddings": [{"values": [0.0] * index.DIMS}]})
    client(monkeypatch, [httpx.Response(429), good])
    index.run_embed()
    assert db.did("update chunks set embedding")[0][0][1:] == (index.MODEL, 1)
    batches[:] = [[(1, "كتاب", "", "نص")]]
    client(monkeypatch, [httpx.Response(200, json={"embeddings": []})])
    with pytest.raises(SystemExit, match="unexpected number"):
        index.run_embed()


def test_retrieval_check(monkeypatch, tmp_path, use, capsys):
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    monkeypatch.setattr(common, "ROOT", tmp_path)
    (tmp_path / "evals").mkdir()
    f = tmp_path / "evals/questions.yaml"
    f.write_text("questions: []")
    with pytest.raises(SystemExit, match="no approved"):
        index.run_eval()
    f.write_text("questions:\n- {question: a, expect_resource: good, status: approved}\n- {question: b, expect_resource: bad, status: approved}\n")
    client(monkeypatch, [httpx.Response(200, json={"embedding": {"values": [0.1]}})])
    use(index, Db(**{"search chunks": [("good",)]}))
    index.run_eval()
    assert "1/2 = 50%" in capsys.readouterr().out

import copy
import itertools

import pytest

from pipeline import asr, books, common, curriculum, index, quran, youtube

T = "نص تجريبي"


def science(**o):
    return {"_file": "x.yaml", "slug": "demo", "title": T, "is_topic": True, "assistant_mode": "topic",
            "stages": [{"number": 1, "title": T, "groups": [{"rule": "all", "items": [
                {"option": 1, "resource": "demo-book", "role": "core"}]}]}],
            "resources": [{"slug": "demo-book", "kind": "book", "title": T, "rights": "unknown", "status": "published",
                           "links": [{"url": "https://example.org/a.pdf"}]}]} | o


def errors(d):
    return curriculum.validate([d])[0]


def test_real_content_is_valid():
    err, _ = curriculum.validate(common.load_sciences())
    assert err == []


def test_valid_demo():
    assert errors(science()) == []


@pytest.mark.parametrize("change, message", [
    (lambda d: d["stages"][0].update(number=2), "not continuous"),
    (lambda d: d["stages"][0]["groups"][0]["items"][0].update(resource="gone"), "does not exist"),
    (lambda d: d["stages"][0]["groups"][0].update(rule="choose", choose_n=2), "choose_n"),
    (lambda d: d["stages"][0].update(prerequisites=[{"stage": "demo/1", "kind": "required"}]), "cycle"),
    (lambda d: d["stages"][0].update(prerequisites=[{"stage": "demo/9", "kind": "required"}]), "does not exist"),
    (lambda d: d["resources"][0].update(links=[]), "without a link"),
    (lambda d: d["resources"][0].update(links=[{"url": "javascript:alert(1)"}]), "bad link"),
    (lambda d: d.update(slug="fiqh"), "explain_only"),
    (lambda d: d["resources"].append(copy.deepcopy(d["resources"][0])), "duplicate"),
])
def test_validation_catches(change, message):
    d = science()
    change(d)
    assert any(message in e for e in errors(d)), errors(d)


def test_seed_escapes_quotes():
    d = science(title="it's")
    assert "it''s" in curriculum.seed_sql(curriculum.payload([d], {"playlists": {}, "videos": {}}))


def test_transcript_chunks_keep_exact_times_and_overlap_one_segment():
    segs = [(i * 10.0, i * 10.0 + 10, "كلمة " * 20) for i in range(40)]
    out = index.chunk_segments(segs)
    assert out[0]["start_s"] == 0 and out[-1]["end_s"] == 400
    for a, b in itertools.pairwise(out):
        assert b["start_s"] == a["end_s"] - 10
        assert a["end_s"] - a["start_s"] <= 120 and index.tokens(a["content"]) <= 500


def test_book_chunks_never_join_two_sections():
    pages = [{"seq": n, "volume": None, "page_label": str(n + 100), "body": f"صفحة {n} " + "كلمة " * 50} for n in range(1, 7)]
    out = index.chunk_pages(pages, [(1, "الباب الأول"), (4, "الباب الثاني")])
    assert {c["heading_path"] for c in out} == {"الباب الأول", "الباب الثاني"}
    assert all(c["seq_to"] < 4 for c in out if c["heading_path"] == "الباب الأول")
    assert next(c for c in out if c["seq_from"] == 4)["page_label"] == "104"


def test_long_paragraph_is_split():
    p = [{"seq": 1, "volume": None, "page_label": "1", "body": "جملة تجريبية قصيرة. " * 400}]
    assert all(index.tokens(c["content"]) <= 600 for c in index.chunk_pages(p, []))


def test_small_parsers():
    assert youtube.seconds("PT1H2M3S") == 3723 and youtube.seconds("P0D") == 0
    srt = "1\n00:00:01,500 --> 00:00:03,000\nنص\nتجريبي\n"
    assert asr.parse_srt(srt) == [{"start_time": 1.5, "end_time": 3.0, "content": "نص تجريبي"}]
    assert quran.parse("1|1|نص تجريبي\n# تعليق\n") == [(1, 1, "نص تجريبي")]
    assert books.strip_html("<p>أ</p><b>ب</b>") == "أ\nب"
    d = books.from_rows([{"content": "أ", "page_number": 7, "section_title": "باب"}, {"content": "ب", "page_number": 8}])
    assert [p["page_label"] for p in d["pages"]] == ["7", "8"] and len(d["sections"]) == 1

"""validate, seed, import: YAML files -> database."""
from __future__ import annotations

import json
import re
from collections import Counter
from urllib.parse import urlparse

from .common import SEED, connect, load_sciences, load_youtube

ROLES = {"core", "parallel", "memorize", "optional", "reference"}
EXTRA = {"optional", "reference"}
KINDS = {"video_series", "video", "book", "article"}
RIGHTS = {"public_domain", "licensed", "permission_granted", "embed_only", "link_only", "unknown"}
STATUS = {"draft", "reviewed", "published"}
SCHOOLS = {None, "hanafi", "maliki", "shafii", "hanbali"}
SHOWN = {None, "shafii"}  # keep in step with madhhabs.enabled (migration 0005)
SLUG = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")


def validate(sciences: list[dict]) -> tuple[list[str], list[str]]:
    """Returns (errors, reports). Errors stop an import; reports are for the owner."""
    err: list[str] = []
    rep: list[str] = []
    by = {}
    res: dict[str, dict] = {}
    for d in sciences:
        s = d.get("slug", "?")
        if not SLUG.match(s):
            err.append(f"{d['_file']}: bad slug {s!r}")
        if s in by:
            err.append(f"duplicate science slug {s}")
        by[s] = d
        for r in d["resources"]:
            rs = r.get("slug", "?")
            if not SLUG.match(rs):
                err.append(f"{s}: bad resource slug {rs!r}")
            if rs in res:
                err.append(f"duplicate resource slug {rs}")
            res[rs] = r
            for field, allowed in (("kind", KINDS), ("rights", RIGHTS), ("status", STATUS)):
                if r.get(field) not in allowed:
                    err.append(f"{rs}: {field} = {r.get(field)!r}")
            if r.get("madhhab") not in SCHOOLS:
                err.append(f"{rs}: unknown school {r.get('madhhab')!r}")
            if not r.get("title"):
                err.append(f"{rs}: no title")
            for link in r.get("links") or []:
                if urlparse(link["url"]).scheme not in ("http", "https"):
                    err.append(f"{rs}: bad link {link['url']!r}")

    def check_parents(s: str) -> None:
        line = []
        while s:
            if s in line:
                err.append(f"parent cycle at {s}")
                break
            line.append(s)
            s = by.get(s, {}).get("parent")

    edges: dict[str, list[str]] = {}
    for d in sciences:
        s = d["slug"]
        if d.get("parent") and d["parent"] not in by:
            err.append(f"{s}: parent {d['parent']} does not exist")
            continue
        check_parents(s)
        if d.get("madhhab") not in SCHOOLS:
            err.append(f"{s}: unknown school")
        if [x["number"] for x in d["stages"]] != list(range(1, len(d["stages"]) + 1)):
            err.append(f"{s}: stage numbers are not continuous")
        for st in d["stages"]:
            here = f"{s}/{st['number']}"
            edges[here] = [p["stage"] for p in st.get("prerequisites", [])]
            if not st.get("groups"):
                err.append(f"{here}: no groups")
            visible_core = 0
            for n, g in enumerate(st.get("groups", []), 1):
                opts = {i["option"] for i in g["items"]}
                if g["rule"] == "choose":
                    if not 1 <= g.get("choose_n", 0) <= len(opts):
                        err.append(f"{here} group {n}: choose_n does not fit {len(opts)} options")
                elif g["rule"] != "all" or g.get("choose_n"):
                    err.append(f"{here} group {n}: bad rule")
                seen = Counter((i["option"], i["resource"]) for i in g["items"])
                if max(seen.values(), default=0) > 1:
                    err.append(f"{here} group {n}: repeated item")
                # the app numbers a step or flags it as optional, never both
                if len({i["role"] in EXTRA for i in g["items"]}) > 1:
                    err.append(f"{here} group {n}: optional and required items in one group")
                for i in g["items"]:
                    if i["role"] not in ROLES:
                        err.append(f"{here}: role {i['role']!r}")
                    r = res.get(i["resource"])
                    if r is None:
                        err.append(f"{here}: resource {i['resource']} does not exist")
                    elif (i["role"] not in EXTRA and r.get("madhhab") in SHOWN
                          and r.get("status") == "published"):
                        visible_core += 1
            if not visible_core and d.get("madhhab") in SHOWN:
                rep.append(f"{here}: لا يظهر للطالب فيها مرجع أساسي (مخفي أو قيد المراجعة أو كلها للتوسع)")
    for here, reqs in edges.items():
        for q in reqs:
            if q not in edges:
                err.append(f"{here}: prerequisite {q} does not exist")
            elif by[q.split("/")[0]].get("madhhab") not in SHOWN and by[here.split("/")[0]].get("madhhab") in SHOWN:
                rep.append(f"{here}: يعتمد على مرحلة مخفية {q}")
    state: dict[str, int] = {}

    def visit(x: str) -> None:
        state[x] = 1
        for y in edges.get(x, []):
            if state.get(y) == 1:
                err.append(f"prerequisite cycle through {y}")
            elif not state.get(y):
                visit(y)
        state[x] = 2

    for x in edges:
        if not state.get(x):
            visit(x)
    return err, rep


def has_link(r: dict) -> bool:
    """An entry without one is still shown, as a title only: nothing the book mentions is left out."""
    return bool(r.get("links") or r.get("youtube_playlist") or r.get("youtube_videos"))


def _person_slug(name: str, seen: dict[str, str]) -> str:
    import hashlib

    s = "p-" + hashlib.sha1(name.encode()).hexdigest()[:12]
    seen[s] = name
    return s


def _lesson(v: dict, checked: str | None) -> dict:
    keep = ("id", "title", "duration_s", "embeddable", "available")
    return {**{k: v[k] for k in keep if v.get(k) is not None}, "checked_at": checked}


def in_order(lessons: list[dict], order: str | list[str] | None) -> list[dict]:
    """YouTube's own order, unless the series is listed backwards or mixed there.

    "number" sorts by the first number in each title, and "bracket" by the number a title carries in square brackets;
    a list of video ids puts those first, in that order.
    """
    if order in ("number", "bracket"):
        found = [re.search(r"\d+" if order == "number" else r"(\d+)\s*\]", v["title"]) for v in lessons]
        rank = {v["id"]: int(m.group(m.lastindex or 0)) if m else 10**6 for v, m in zip(lessons, found, strict=True)}
    else:
        rank = {v: n for n, v in enumerate(order or [])}
    return sorted(lessons, key=lambda v: rank.get(v["id"], 10**6))


def payload(sciences: list[dict], yt: dict) -> dict:
    people: dict[str, str] = {}
    resources, out, pre = [], [], []
    checked = yt.get("checked_at")
    for n, d in enumerate(sciences, 1):
        for r in d["resources"]:
            x = {k: r.get(k) for k in ("slug", "kind", "title", "subtitle", "madhhab", "rights", "status",
                                       "link_note", "youtube_playlist", "archive_org_id")}
            for who in ("author", "speaker"):
                if r.get(who):
                    x[who] = _person_slug(r[who], people)
            x["links"] = [{"label": k.get("label"), "url": k["url"], "host": urlparse(k["url"]).hostname}
                          for k in r.get("links") or []]
            if r.get("youtube_playlist"):
                found = yt["playlists"].get(r["youtube_playlist"], {}).get("lessons", [])
            else:
                flat = {v["id"]: v for p in yt["playlists"].values() for v in p["lessons"]} | yt["videos"]
                found = [flat.get(v) or {"id": v, "title": r["title"]} for v in r.get("youtube_videos") or []]
            # a video that the playlist holds but that is no lesson of the series
            ids = set(r.get("lesson_skip") or [])
            found = in_order(found, r.get("lesson_order"))
            x["lessons"] = [_lesson(v, checked) for v in found if not (v["id"] in ids or ids.add(v["id"]))]
            resources.append(x)
        sc = {k: d.get(k) for k in ("slug", "parent", "title", "summary", "author_note", "madhhab",
                                    "source_pages", "stages")}
        sc["sort"] = n
        out.append(sc)
        for st in d["stages"]:
            for p in st.get("prerequisites", []):
                rs, rn = p["stage"].split("/")
                pre.append({"science": d["slug"], "stage": st["number"], "requires_science": rs,
                            "requires_stage": int(rn), "kind": p["kind"], "note": p.get("note")})
    return {"people": [{"slug": k, "name": v} for k, v in sorted(people.items())],
            "resources": resources, "sciences": out, "prerequisites": pre}


def seed_sql(p: dict) -> str:
    def q(v) -> str:
        return "'" + json.dumps(v, ensure_ascii=False, separators=(",", ":")).replace("'", "''") + "'::jsonb"

    rows = ["-- Generated by `pipeline seed` from content/. Do not edit by hand.",
            "set standard_conforming_strings = on;", f"select import_people({q(p['people'])});"]
    rows += [f"select import_resource({q(r)});" for r in p["resources"]]
    rows += [f"select import_science({q(s)});" for s in p["sciences"]]
    rows += [f"select import_prerequisites({q(p['prerequisites'])});"]
    return "\n".join(rows) + "\n"


def table(sciences: list[dict]) -> str:
    """Found / with a link / title only / hidden for every science."""
    res = {r["slug"]: r for d in sciences for r in d["resources"]}
    rows = [("العلم", "المراحل", "المراجع", "برابط", "عنوان بلا رابط", "مخفي")]
    tot = [0] * 5
    for d in sciences:
        if not d["stages"]:
            continue
        used = {i["resource"] for s in d["stages"] for g in s["groups"] for i in g["items"]}
        hid = {u for u in used if d.get("madhhab") not in SHOWN or res[u].get("madhhab") not in SHOWN
               or res[u]["status"] != "published"}
        pub = {u for u in used - hid if has_link(res[u])}
        v = [len(d["stages"]), len(used), len(pub), len(used) - len(pub) - len(hid), len(hid)]
        tot = [a + b for a, b in zip(tot, v)]
        rows.append((d["title"], *map(str, v)))
    rows.append(("المجموع", *map(str, tot)))
    return "\n".join("| " + " | ".join(r) + " |" + ("\n|" + "---|" * 6 if n == 0 else "") for n, r in enumerate(rows))


def run_validate() -> list[dict]:
    sc = load_sciences()
    err, rep = validate(sc)
    for r in rep:
        print("note:", r)
    if err:
        raise SystemExit("\n".join("ERROR " + e for e in err))
    print(table(sc))
    print(f"OK: {len(sc)} files, no errors, {len(rep)} notes")
    return sc


def run_seed() -> None:
    sc = run_validate()
    SEED.write_text(seed_sql(payload(sc, load_youtube())), encoding="utf-8")
    print("wrote", SEED.name, SEED.stat().st_size // 1024, "KB")


def run_import() -> None:
    run_seed()
    with connect() as db:
        before = _counts(db)
        db.execute(SEED.read_text(encoding="utf-8"))
        db.commit()
        print("rows before", before, "\nrows after ", _counts(db))


def _counts(db) -> dict:
    names = ["people", "sciences", "stages", "step_groups", "items", "resources", "resource_links", "lessons"]
    return {t: db.execute(f"select count(*) from {t}").fetchone()[0] for t in names}

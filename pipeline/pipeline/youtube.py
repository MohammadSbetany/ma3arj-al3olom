"""Series order, titles, durations and availability from the YouTube Data API. Run at least every 30 days."""
from __future__ import annotations

import datetime as dt
import json
import re

from .common import YOUTUBE, Polite, load_sciences, load_youtube, need


def seconds(iso: str) -> int:
    m = re.fullmatch(r"P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?", iso or "")
    if not m:
        return 0
    d, h, mi, s = (int(x or 0) for x in m.groups())
    return d * 86400 + h * 3600 + mi * 60 + s


def run() -> None:
    key = need("YOUTUBE_API_KEY")
    api = Polite("https://www.googleapis.com/youtube/v3", 0.1, "youtube")
    old = load_youtube()
    playlists, singles = set(), set()
    for d in load_sciences():
        for r in d["resources"]:
            if r.get("youtube_playlist"):
                playlists.add(r["youtube_playlist"])
            singles.update(r.get("youtube_videos") or [])
    order: dict[str, list[str]] = {}
    for p in sorted(playlists):
        ids, token = [], None
        while True:
            q = {"part": "contentDetails", "playlistId": p, "maxResults": 50, "key": key}
            page = api.get("/playlistItems", q | ({"pageToken": token} if token else {}))
            if page is None:
                print("playlist not found, keeping the last known list:", p)
                ids = [v["id"] for v in old["playlists"].get(p, {}).get("lessons", [])]
                break
            ids += [i["contentDetails"]["videoId"] for i in page["items"]]
            token = page.get("nextPageToken")
            if not token:
                break
        order[p] = list(dict.fromkeys(ids))
    want = sorted({v for ids in order.values() for v in ids} | singles)
    known = {v["id"]: v for p in old["playlists"].values() for v in p["lessons"]} | old["videos"]
    info: dict[str, dict] = {}
    for n in range(0, len(want), 50):
        q = {"part": "snippet,contentDetails,status", "id": ",".join(want[n:n + 50]), "maxResults": 50, "key": key}
        for v in (api.get("/videos", q) or {"items": []})["items"]:
            info[v["id"]] = {"id": v["id"], "title": v["snippet"]["title"],
                             "duration_s": seconds(v["contentDetails"].get("duration", "")) or None,
                             "embeddable": v["status"].get("embeddable", True),
                             "available": v["status"].get("privacyStatus") != "private"}

    def one(v: str) -> dict:
        gone = {"id": v, "title": known.get(v, {}).get("title", "مقطع غير متاح"), "available": False}
        return info.get(v, gone)

    data = {"checked_at": dt.date.today().isoformat(), "source": "YouTube Data API v3",
            "playlists": {p: {"lessons": [one(v) for v in ids]} for p, ids in order.items()},
            "videos": {v: one(v) for v in sorted(singles)}}
    YOUTUBE.write_text(json.dumps(data, ensure_ascii=False, indent=0), encoding="utf-8")
    gone = [v for v in want if v not in info]
    print(f"{len(order)} series, {len(want)} videos, {len(gone)} unavailable. Now run: pipeline import")

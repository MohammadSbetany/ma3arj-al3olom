"""Paths, environment, database and polite HTTP shared by every job."""
from __future__ import annotations

import json
import os
import time
from pathlib import Path

import httpx
import yaml

ROOT = Path(__file__).resolve().parents[2]
CONTENT = ROOT / "content"
SCIENCES = CONTENT / "sciences"
YOUTUBE = CONTENT / "youtube.json"
CACHE = ROOT / ".cache"
SEED = ROOT / "supabase" / "seed.sql"


def load_env() -> None:
    """Read .env.local without overriding variables that are already set."""
    f = ROOT / ".env.local"
    if not f.exists():
        return
    for line in f.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            if v.strip():
                os.environ.setdefault(k.strip(), v.strip().strip("\"'"))


def need(name: str) -> str:
    v = os.environ.get(name)
    if not v:
        raise SystemExit(f"{name} is not set. Add it to .env.local first (see SETUP.md).")
    return v


def connect():
    import psycopg

    return psycopg.connect(need("DATABASE_URL"), prepare_threshold=None)


def load_sciences(folder: Path = SCIENCES) -> list[dict]:
    out = []
    for f in sorted(folder.glob("*.yaml")):
        d = yaml.safe_load(f.read_text(encoding="utf-8"))
        d["_file"] = f.name
        d.setdefault("stages", [])
        d.setdefault("resources", [])
        out.append(d)
    return out


def load_youtube() -> dict:
    if YOUTUBE.exists():
        return json.loads(YOUTUBE.read_text(encoding="utf-8"))
    return {"playlists": {}, "videos": {}}


class Polite:
    """One request at a time, a minimum gap, Retry-After respected, raw JSON cached on disk."""

    def __init__(self, base: str, gap: float, cache: str, headers: dict | None = None):
        self.c = httpx.Client(base_url=base, timeout=60, headers=headers or {}, follow_redirects=True)
        self.gap, self.last = gap, 0.0
        self.dir = CACHE / cache
        self.dir.mkdir(parents=True, exist_ok=True)

    def get(self, path: str, params: dict | None = None, key: str | None = None) -> dict | None:
        f = self.dir / f"{key}.json" if key else None
        if f and f.exists():
            return json.loads(f.read_text(encoding="utf-8"))
        for attempt in range(6):
            wait = self.last + self.gap - time.monotonic()
            if wait > 0:
                time.sleep(wait)
            self.last = time.monotonic()
            r = self.c.get(path, params=params)
            if r.status_code == 404:
                return None
            if r.status_code == 429 or r.status_code >= 500:
                time.sleep(float(r.headers.get("Retry-After", 5 * (attempt + 1))))
                continue
            r.raise_for_status()
            data = r.json()
            if f:
                f.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
            return data
        raise RuntimeError(f"gave up on {path}")

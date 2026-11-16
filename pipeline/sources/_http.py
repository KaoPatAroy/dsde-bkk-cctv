"""Polite HTTP helper: one Session, <=1 req/s, retries with backoff, on-disk raw cache.

The 1 request/second throttle is enforced per process only (module-level timer): run one
fetching process at a time per host. Do not start parallel workers against a live site.

Every network response is stored under ``data/raw/web/<source>/<key>.<ext>`` together with a
``<key>.<ext>.meta.json`` sidecar (url, method, status, fetched_at). Re-runs read the cache
unless ``refresh=True``.
"""

from __future__ import annotations

import hashlib
import json
import threading
import time
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import urlparse

import requests

from pipeline import config

USER_AGENT = "dsde-bkk-cctv student research (Chulalongkorn)"
MIN_INTERVAL_S = 1.0
# Hosts whose robots.txt asks for a longer delay (checked 16 Nov 2026).
HOST_MIN_INTERVAL_S = {"datagov.mot.go.th": 10.0}
RAW_WEB = config.DATA / "raw" / "web"
SILVER = config.DATA / "silver"
GOLD = config.DATA / "gold"

_session: requests.Session | None = None
_host_locks: dict[str, threading.Lock] = {}
_host_last: dict[str, float] = {}
_registry_lock = threading.Lock()


def session() -> requests.Session:
    global _session
    if _session is None:
        _session = requests.Session()
        _session.headers["User-Agent"] = USER_AGENT
    return _session


def _throttle(url: str = "") -> None:
    """Block until the host's minimum interval has passed since its last request (thread-safe)."""
    host = urlparse(url).netloc
    with _registry_lock:
        lock = _host_locks.setdefault(host, threading.Lock())
    with lock:
        gap = HOST_MIN_INTERVAL_S.get(host, MIN_INTERVAL_S)
        wait = gap - (time.monotonic() - _host_last.get(host, -1e9))
        if wait > 0:
            time.sleep(wait)
        _host_last[host] = time.monotonic()


def cache_key(*parts: object) -> str:
    return hashlib.sha1("|".join(map(str, parts)).encode()).hexdigest()[:16]


def fetch(
    source: str,
    url: str,
    *,
    method: str = "GET",
    data: dict | str | None = None,
    params: dict | None = None,
    key: str | None = None,
    ext: str = "html",
    refresh: bool = False,
    retries: int = 4,
    timeout: int = 90,
) -> bytes:
    """Return the response body (bytes), from cache when available."""
    d = RAW_WEB / source
    d.mkdir(parents=True, exist_ok=True)
    key = key or cache_key(
        method,
        url,
        json.dumps(data, sort_keys=True, default=str),
        json.dumps(params, sort_keys=True, default=str),
    )
    path = d / f"{key}.{ext}"
    if path.exists() and not refresh:
        return path.read_bytes()
    last_exc: Exception | None = None
    for attempt in range(retries):
        _throttle(url)
        try:
            r = session().request(method, url, data=data, params=params, timeout=timeout)
            if r.status_code in (429, 500, 502, 503, 504):
                raise requests.HTTPError(f"HTTP {r.status_code}")
            r.raise_for_status()
            path.write_bytes(r.content)
            meta = {
                "url": r.url if method == "GET" else url,
                "method": method,
                "status": r.status_code,
                "fetched_at": datetime.now(UTC).isoformat(timespec="seconds"),
                "bytes": len(r.content),
            }
            Path(str(path) + ".meta.json").write_text(json.dumps(meta), encoding="utf-8")
            return r.content
        except requests.RequestException as e:
            last_exc = e
            time.sleep(2 * 2**attempt)
    raise RuntimeError(f"fetch failed after {retries} tries: {url}: {last_exc}")


def fetch_json(source: str, url: str, **kw):
    return json.loads(fetch(source, url, ext="json", **kw))


def fetched_at(source: str) -> str:
    """Latest fetch timestamp among the sidecars of a source (for the README/report)."""
    ts = [
        json.loads(p.read_text(encoding="utf-8"))["fetched_at"]
        for p in (RAW_WEB / source).glob("*.meta.json")
    ]
    return max(ts) if ts else ""

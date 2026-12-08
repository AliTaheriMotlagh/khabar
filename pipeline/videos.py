"""Mehrzad's YouTube channel as data/videos.json, for the site's /videos/ section (PLAN.md P1-A).

Three sources, merged by video id:
- the channel's Telegram posts that share a video of his (always there; brings Gholam's Persian when he wrote one);
- yt-dlp (`--flat-playlist` on /videos and /streams for the list, then the full metadata of new ids only: date,
  duration, description, chapters). GitHub's runners reach YouTube; the dev machine doesn't. Once a day (VIDEOS_EVERY_H);
- the channel's RSS feed (newest 15) when yt-dlp is missing or YouTube blocks it.

    python -m pipeline.videos            # update data/videos.json (yt-dlp/RSS when due, the posts always)
    python -m pipeline.videos --posts    # only from the posts, no network
    python -m pipeline.videos --summarize [--limit=N]   # Persian summaries from subtitles (needs the model, P2-3)
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from typing import Optional
from urllib.parse import urlsplit

import httpx

from . import config, enrich, shape

CHANNEL_URL = os.getenv("YT_CHANNEL", "https://www.youtube.com/@mehrzad.samadi")
VIDEOS = config.DATA_DIR / "videos.json"
EVERY_H = float(os.getenv("VIDEOS_EVERY_H", "20"))
DESC_MAX = 3000

# «51. Beni: Camera Robot [Persian]» → episode 51; «Live 1: News and Graph Engineering» → live 1.
EPISODE_RE = re.compile(r"^\s*(\d+)\s*[.\-–:]\s*(.+?)\s*(?:\[(?:Persian|فارسی)\])?\s*$", re.I)
LIVE_RE = re.compile(r"^\s*Live\s*(\d+)\s*[:\-–]\s*(.+?)\s*$", re.I)
CHAPTER_RE = re.compile(r"^\s*(?:\(?)((?:\d{1,2}:)?\d{1,2}:\d{2})(?:\)?)\s*[-–—:]?\s*(.+?)\s*$")
LINK_RE = re.compile(r"https?://[^\s)>\]]+")
# A link YouTube shortened for display («https://code.claude.com/docs/en/how-c...»): its description is fetched again.
SHORTENED = re.compile(r"https?://\S+?(?:\.\.\.|…)(?:\s|$)")
REFETCH_MAX = int(os.getenv("VIDEOS_REFETCH_MAX", "5"))
# Invisible direction marks YouTube now puts in titles («\u200e53. \u2067کلاد کد…\u2069 | …», 2026-11-28): without
# stripping them «53.» isn't at the start and the episode isn't recognised (no number → not his series → never synced).
BIDI = re.compile("[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]")


def clean_title(title: str) -> str:
    return BIDI.sub("", title or "").strip()


def parse_title(title: str) -> dict:
    title = clean_title(title)
    live = LIVE_RE.match(title or "")
    if live:
        return {"n": int(live.group(1)), "name": live.group(2), "live": True}
    ep = EPISODE_RE.match(title or "")
    if ep:
        return {"n": int(ep.group(1)), "name": ep.group(2), "live": False}
    return {"n": None, "name": (title or "").strip(), "live": False}


def _seconds(stamp: str) -> int:
    parts = [int(p) for p in stamp.split(":")]
    s = 0
    for p in parts:
        s = s * 60 + p
    return s


def chapters(description: str) -> list[dict]:
    """Chapters from the description's timestamps ("00:00 Intro"), when it starts at 0 and has at least 3."""
    out = []
    for line in (description or "").splitlines():
        m = CHAPTER_RE.match(line)
        if m:
            out.append({"t": _seconds(m.group(1)), "title": m.group(2)})
    return out if len(out) >= 3 and out[0]["t"] == 0 else []


def links(description: str, known: list[str] | None = None) -> list[str]:
    """The description's links. YouTube hands some out shortened for display («https://code.claude.com/docs/en/how-c...»):
    such a link is completed from `known` (the channel post's own links) when one starts with it, else left out —
    a reader would land on a page that doesn't exist."""
    seen = []
    for m in LINK_RE.finditer(description or ""):
        raw = m.group(0)
        url = raw.rstrip(".,;…")
        if raw.endswith("...") or raw.endswith("…") or (description or "")[m.end() : m.end() + 1] == "…":
            url = next((k for k in known or [] if k.startswith(url) and len(k) > len(url)), "")
            if not url:
                continue
        if url not in seen and not re.search(r"youtube\.com/@|youtube\.com/channel|t\.me/|instagram\.com|linkedin\.com", url):
            seen.append(url)
    return seen[:12]


def post_urls(pid: Optional[int]) -> list[str]:
    """Every link in a channel post (its text and its link list), for completing a description's shortened ones."""
    if not pid:
        return []
    try:
        post = json.loads((config.POSTS_DIR / f"{pid}.json").read_text("utf-8"))
    except (OSError, ValueError):
        return []
    return [u.rstrip(".,;") for u in LINK_RE.findall(post.get("text") or "")] + [l.get("url") or "" for l in post.get("links") or []]


# ---- sources ----

def from_posts() -> dict[str, dict]:
    """Videos the channel shared itself as a bare link: Mehrzad's episodes and lives."""
    found: dict[str, dict] = {}
    for path in config.POSTS_DIR.glob("*.json"):
        post = json.loads(path.read_text("utf-8"))
        if post.get("digest") or post.get("forwarded_from"):
            continue
        if len(re.findall(r"[^\W\d_]", re.sub(r"https?://\S+", "", post.get("text", "")))) > 40:
            continue
        urls = [post.get("text", "")] + [l.get("url", "") for l in post.get("links") or []] + [(post.get("preview") or {}).get("url") or ""]
        vid = next((m.group(1) for u in urls if (m := enrich.YOUTUBE_RE.search(u))), None)
        if not vid:
            continue
        titles = [l.get("title") for l in post.get("links") or [] if l.get("kind") == "youtube" or "youtu" in l.get("url", "")]
        titles.append((post.get("preview") or {}).get("title"))
        title = next((clean_title(t) for t in titles if t and not shape.WALL_TITLE.search(t)), None)
        meta = parse_title(title or "")
        # Only his series («NN. … [Persian]», «Live N: …»): not every video the channel links to is his.
        if not title or meta["n"] is None:
            continue
        prev = found.get(vid)
        if prev and prev["post"] < post["id"]:
            continue  # the first post about it is the announcement
        found[vid] = {"id": vid, "title": title, "date": post["date"][:10], "post": post["id"]}
    return found


def _yt_dlp(*args: str) -> Optional[dict]:
    exe = yt_dlp_exe()
    if not exe:
        return None
    try:
        out = subprocess.run([exe, "--no-warnings", "--ignore-no-formats-error", "-J", *args], capture_output=True, text=True, timeout=240, check=True)
        return json.loads(out.stdout)
    except (subprocess.SubprocessError, json.JSONDecodeError) as exc:
        print(f"  ! yt-dlp {' '.join(args)}: {str(exc)[:300]}")
        return None


def from_yt_dlp(known: dict[str, dict]) -> tuple[dict[str, dict], Optional[str]]:
    """The channel's whole list, and full metadata for ids not known yet (or known without a description)."""
    found: dict[str, dict] = {}
    channel_id = None
    for tab, live in (("videos", False), ("streams", True)):
        data = _yt_dlp("--flat-playlist", f"{CHANNEL_URL}/{tab}")
        if not data:
            continue
        channel_id = channel_id or data.get("channel_id") or data.get("id")
        for e in data.get("entries") or []:
            if e.get("id") and e.get("title"):
                found[e["id"]] = {"id": e["id"], "title": e["title"], "duration": e.get("duration"), **({"live": True} if live else {})}
    refetch = 0
    for vid, v in found.items():
        desc = (known.get(vid) or {}).get("description")
        if desc is not None and not SHORTENED.search(desc):
            continue
        if desc is not None:
            # Known, but its links were shortened: a few a day, in case YouTube now gives them whole.
            if refetch >= REFETCH_MAX:
                continue
            refetch += 1
        full = _yt_dlp("--skip-download", f"https://www.youtube.com/watch?v={vid}")
        if not full:
            continue
        up = full.get("upload_date") or ""
        v.update({
            "title": full.get("title") or v["title"],
            "date": f"{up[:4]}-{up[4:6]}-{up[6:8]}" if len(up) == 8 else None,
            "duration": full.get("duration") or v.get("duration"),
            "description": (full.get("description") or "")[:DESC_MAX],
            "chapters": [{"t": int(c["start_time"]), "title": c["title"]} for c in full.get("chapters") or []] or None,
        })
    return found, channel_id


def from_rss(http: httpx.Client, channel_id: str) -> dict[str, dict]:
    ns = {"a": "http://www.w3.org/2005/Atom", "yt": "http://www.youtube.com/xml/schemas/2015", "media": "http://search.yahoo.com/mrss/"}
    resp = http.get(f"https://www.youtube.com/feeds/videos.xml?channel_id={channel_id}")
    resp.raise_for_status()
    found = {}
    for entry in ET.fromstring(resp.content).findall("a:entry", ns):
        vid = entry.findtext("yt:videoId", namespaces=ns)
        desc = entry.findtext("media:group/media:description", namespaces=ns)
        if vid:
            found[vid] = {"id": vid, "title": entry.findtext("a:title", namespaces=ns), "date": (entry.findtext("a:published", namespaces=ns) or "")[:10],
                          **({"description": desc[:DESC_MAX]} if desc is not None else {})}
    return found


# ---- the file ----

def load() -> dict:
    if VIDEOS.exists():
        return json.loads(VIDEOS.read_text("utf-8"))
    return {"channel": {"url": CHANNEL_URL, "id": None}, "checked": None, "videos": []}


def merge(old: dict, *sources: dict[str, dict]) -> list[dict]:
    """Every source's fields over the stored ones, a field only replaced by a real value."""
    by_id = {v["id"]: dict(v) for v in old.get("videos", [])}
    for src in sources:
        for vid, v in src.items():
            cur = by_id.setdefault(vid, {"id": vid})
            for k, val in v.items():
                if val not in (None, "", []):
                    cur[k] = val
    out = []
    for v in by_id.values():
        if v.get("title"):
            v["title"] = clean_title(v["title"])
        meta = parse_title(v.get("title", ""))
        v["n"], v["name"] = meta["n"], meta["name"]
        v["live"] = bool(v.get("live") or meta["live"])
        if v.get("description"):
            v["chapters"] = v.get("chapters") or chapters(v["description"]) or None
            v["links"] = links(v["description"], post_urls(v.get("post"))) or None
        out.append({k: val for k, val in v.items() if val is not None})
    # Newest first: by date, then by number.
    return sorted(out, key=lambda v: (v.get("date") or "", v.get("n") or 0), reverse=True)


def update(network: bool = True) -> bool:
    data = load()
    posts = from_posts()
    checked = data.get("checked")
    due = network and (not checked or datetime.fromisoformat(checked) < datetime.now(timezone.utc) - timedelta(hours=EVERY_H))
    # A post shares a video the file doesn't have yet: a new episode, look now.
    known = {v["id"] for v in data.get("videos", [])}
    due = due or (network and any(vid not in known for vid in posts))
    sources = [posts]
    if due:
        listed, channel_id = from_yt_dlp({v["id"]: v for v in data.get("videos", [])})
        if channel_id:
            data["channel"]["id"] = channel_id
        if listed:
            sources.insert(0, listed)
        # The feed too (the newest 15): its descriptions are the uploader's text, links whole. After the list, so a
        # whole description replaces a shortened one; one it shortened too changes nothing.
        if data["channel"].get("id"):
            try:
                with httpx.Client(timeout=30, headers={"User-Agent": config.USER_AGENT}) as http:
                    rss = from_rss(http, data["channel"]["id"])
                if listed:
                    rss = {k: {"description": x["description"]} for k, x in rss.items()
                           if (k in listed or k in known) and x.get("description") and not SHORTENED.search(x["description"])}
                sources.insert(1 if listed else 0, rss)
            except (httpx.HTTPError, ET.ParseError) as exc:
                print(f"  ! youtube rss: {exc}")
        data["checked"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    before = json.dumps(data.get("videos", []), ensure_ascii=False, sort_keys=True)
    data["videos"] = merge(data, *sources)
    if network:
        n = check_links(data)
        if n:
            print(f"videos: {n} links checked")
    changed = json.dumps(data["videos"], ensure_ascii=False, sort_keys=True) != before
    if changed or due or not VIDEOS.exists():
        VIDEOS.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", "utf-8")
    print(f"videos: {len(data['videos'])} ({'changed' if changed else 'no change'})")
    return changed


# ---- subtitles → data/transcripts/<id>.json ----
# The video's subtitles (yt-dlp: Persian first, then English; uploaded before automatic). YouTube refuses GitHub's
# runners now and then («Sign in to confirm you're not a bot»): the reason is logged and stored as `subs`, and asked
# again after SUBS_RETRY_DAYS, never on every crawl. Anywhere YouTube answers (a Mac on a VPN):
# `python -m pipeline.videos --transcripts` fetches what's missing, no model needed. YT_DLP_ARGS adds arguments
# (e.g. `--cookies cookies.txt`).
TRANSCRIPTS = config.DATA_DIR / "transcripts"
SUBS_RETRY_DAYS = float(os.getenv("SUBS_RETRY_DAYS", "7"))
SUBS_PER_RUN = int(os.getenv("SUBS_PER_RUN", "2"))  # yt-dlp takes ~6 s even to say no: a few episodes a run
# What YouTube says of a video its uploader removed or made private (not a refusal: asking again changes nothing).
GONE = re.compile(r"removed by the uploader|Private video|video has been removed|account associated with this video has been terminated")
VTT_TIME = re.compile(r"^(\d{2}):(\d{2}):(\d{2})\.\d{3} --> ")


def vtt_segments(vtt: str, every: int = 8) -> list[list]:
    """[[start second, text], …] from a WebVTT file: the rolling auto-caption repeats removed, lines joined into
    pieces of about `every` seconds (a sentence end closes one early)."""
    out: list[list] = []
    last, t = "", 0
    for line in vtt.splitlines():
        m = VTT_TIME.match(line)
        if m:
            t = int(m.group(1)) * 3600 + int(m.group(2)) * 60 + int(m.group(3))
            continue
        line = re.sub(r"<[^>]+>", "", line).replace("&nbsp;", " ").replace("&amp;", "&").strip()
        if not line or line == "WEBVTT" or line.startswith(("Kind:", "Language:", "NOTE")) or line == last or "-->" in line:
            continue
        # Auto captions repeat the previous line's tail at the start of the next one.
        if last and line.startswith(last):
            line = line[len(last):].strip()
            if not line:
                continue
        last = line
        if out and t - out[-1][0] < every and not re.search(r"[.!?؟]$", out[-1][1]):
            out[-1][1] = f"{out[-1][1]} {line}"
        else:
            out.append([t, line])
    return [[s, re.sub(r"\s+", " ", x).strip()] for s, x in out if x.strip()]


def vtt_text(vtt: str) -> str:
    """Plain text with a [m:ss] stamp every ~30 s, for the model's notes."""
    return transcript_text(vtt_segments(vtt))


def transcript_text(segments: list[list]) -> str:
    out, stamp_at = [], -30
    for t, x in segments:
        if t - stamp_at >= 30:
            out.append(f"[{t // 60}:{t % 60:02d}]")
            stamp_at = t
        out.append(x)
    return " ".join(out)


def transcript(vid: str) -> Optional[dict]:
    try:
        return json.loads((TRANSCRIPTS / f"{vid}.json").read_text("utf-8"))
    except (OSError, ValueError):
        return None


def yt_dlp_exe() -> Optional[str]:
    """`YT_DLP` (a newer one than the venv's: YouTube keeps changing) or the one on PATH."""
    return os.getenv("YT_DLP") or shutil.which("yt-dlp")


def fetch_subtitles(vid: str) -> tuple[Optional[dict], Optional[str]]:
    """(the transcript, None) or (None, why not). Persian first; English only when there's no Persian (each track is
    a request, and YouTube answers too many with 429 — a refused English track must not lose the Persian one)."""
    exe = yt_dlp_exe()
    if not exe:
        return None, "no yt-dlp"
    import shlex
    import tempfile
    from pathlib import Path

    why = None
    for langs in ("fa,fa-orig", "en,en-orig"):
        with tempfile.TemporaryDirectory() as tmp:
            try:
                out = subprocess.run([exe, "--no-warnings", "--skip-download", "--write-subs", "--write-auto-subs", "--sub-langs", langs,
                                      "--sub-format", "vtt", *shlex.split(os.getenv("YT_DLP_ARGS", "")), "-o", f"{tmp}/%(id)s.%(ext)s",
                                      f"https://www.youtube.com/watch?v={vid}"], capture_output=True, text=True, timeout=120)
            except subprocess.SubprocessError as exc:
                return None, str(exc)[:200]
            # Uploaded subtitles before automatic ones (-orig is the automatic track).
            files = sorted(Path(tmp).glob("*.vtt"), key=lambda f: (1 if "-orig" in f.name else 0, f.name))
            if files:
                segs = vtt_segments(files[0].read_text("utf-8", errors="replace"))
                if len(segs) < 5:
                    return None, "subtitles too short"
                return {"id": vid, "lang": langs[:2], "file": files[0].name.split(".", 1)[1], "segments": segs}, None
            if out.returncode:
                # The command line says nothing; the last lines of what yt-dlp said are the reason.
                return None, " ".join((out.stderr or out.stdout or "").strip().splitlines()[-2:])[:300] or f"exit {out.returncode}"
            why = "no subtitles"
    return None, why


def subs_due(v: dict) -> bool:
    if v.get("gone") or (TRANSCRIPTS / f"{v['id']}.json").exists():
        return False
    tried = (v.get("subs") or {}).get("at")
    return not tried or datetime.fromisoformat(tried) < datetime.now(timezone.utc) - timedelta(days=SUBS_RETRY_DAYS)


def get_transcript(v: dict) -> Optional[dict]:
    """The stored transcript, or one fetched now when it's due (its failure remembered on the video)."""
    have = transcript(v["id"])
    if have or not subs_due(v):
        return have
    got, why = fetch_subtitles(v["id"])
    if why == "no yt-dlp":
        return None  # this machine can't ask: nothing to remember about YouTube
    if got:
        TRANSCRIPTS.mkdir(parents=True, exist_ok=True)
        (TRANSCRIPTS / f"{v['id']}.json").write_text(json.dumps(got, ensure_ascii=False, indent=0) + "\n", "utf-8")
        v.pop("subs", None)
        print(f"  ✓ subtitles {v['id']}: {len(got['segments'])} pieces ({got['lang']})")
        return got
    v["subs"] = {"at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "error": why}
    if GONE.search(why or ""):
        # Taken down or made private by Mehrzad: the site leaves it out (src/lib/videos.ts), the pipeline stops asking.
        v["gone"] = v["subs"]["at"][:10]
    print(f"  ! subtitles {v['id']}: {why}")
    return None


# ---- the description's links, checked (no model) ----
# Each link: does it still open, and what is it (a paper's title and authors from arXiv, a repository's description
# and stars from GitHub, else the page's own title and description). Sites that turn robots away (401/403/429/5xx)
# are "unknown", never "dead": only 404/410 or a name that doesn't resolve is. Checked again after LINKS_EVERY_DAYS.
LINKS_EVERY_DAYS = float(os.getenv("LINKS_EVERY_DAYS", "14"))
LINKS_BUDGET = float(os.getenv("LINKS_BUDGET", "40"))
ARXIV_ID = re.compile(r"arxiv\.org/(?:abs|pdf)/(\d{4}\.\d{4,5})")
GITHUB_REPO = re.compile(r"^https?://github\.com/([\w.-]+)/([\w.-]+)")
META = re.compile(r"<meta\s+[^>]*(?:property|name)=[\"'](og:title|og:description|description)[\"'][^>]*>", re.I)
TITLE = re.compile(r"<title[^>]*>(.*?)</title>", re.I | re.S)


def _attr(tag: str, name: str) -> str:
    m = re.search(rf"{name}=[\"']([^\"']*)[\"']", tag, re.I)
    return m.group(1) if m else ""


def _unescape(s: str) -> str:
    import html

    return " ".join(html.unescape(s or "").split())


def check_link(http: httpx.Client, url: str) -> dict:
    today = datetime.now(timezone.utc).date().isoformat()
    info: dict = {"checked": today}
    try:
        if m := ARXIV_ID.search(url):
            r = http.get("https://export.arxiv.org/api/query", params={"id_list": m.group(1)}, timeout=20)
            r.raise_for_status()
            atom = "{http://www.w3.org/2005/Atom}"
            e = next(ET.fromstring(r.content).iter(f"{atom}entry"), None)
            title = " ".join(((e.findtext(f"{atom}title") if e is not None else "") or "").split())
            if title and title != "Error":
                authors = [a.findtext(f"{atom}name") for a in e.iter(f"{atom}author")]
                return {**info, "ok": True, "kind": "paper", "title": title[:200], "by": ", ".join(a for a in authors[:3] if a) + (" …" if len(authors) > 3 else ""),
                        "about": " ".join((e.findtext(f"{atom}summary") or "").split())[:300]}
            return {**info, "ok": False, "status": 404}
        if (m := GITHUB_REPO.search(url)) and m.group(1).lower() not in {"orgs", "sponsors", "features", "topics", "marketplace"}:
            token = os.getenv("GITHUB_TOKEN")
            head = {"Accept": "application/vnd.github+json", **({"Authorization": f"Bearer {token}"} if token else {})}
            r = http.get(f"https://api.github.com/repos/{m.group(1)}/{m.group(2).removesuffix('.git')}", headers=head, timeout=20)
            if r.status_code == 404:
                return {**info, "ok": False, "status": 404, "kind": "code"}
            r.raise_for_status()
            j = r.json()
            return {**info, "ok": True, "kind": "code", "title": j.get("full_name") or "", "about": (j.get("description") or "")[:300],
                    "stars": j.get("stargazers_count") or 0, **({"lang": j["language"]} if j.get("language") else {})}
        r = http.get(url, timeout=20, follow_redirects=True, headers={"User-Agent": config.USER_AGENT, "Accept": "text/html,*/*"})
        if r.status_code in (404, 410):
            return {**info, "ok": False, "status": r.status_code}
        if r.status_code >= 400:
            return {**info, "ok": None, "status": r.status_code}
        out = {**info, "ok": True}
        if str(r.url) != url and urlsplit(str(r.url)).netloc != urlsplit(url).netloc:
            out["moved"] = str(r.url)[:300]
        if "html" in r.headers.get("content-type", ""):
            page = r.text[:200_000]
            metas = {(_attr(t, "property") or _attr(t, "name")).lower(): _unescape(_attr(t, "content")) for t in (m.group(0) for m in META.finditer(page))}
            tm = TITLE.search(page)
            title = metas.get("og:title") or (_unescape(tm.group(1)) if tm else "")
            about = metas.get("og:description") or metas.get("description") or ""
            if title and not shape.WALL_TITLE.search(title):
                out["title"] = title[:200]
            if about:
                out["about"] = about[:300]
        elif "pdf" in r.headers.get("content-type", ""):
            out["kind"] = "pdf"
        return out
    except httpx.ConnectError:
        return {**info, "ok": False, "status": 0}
    except (httpx.HTTPError, ET.ParseError, ValueError) as exc:
        return {**info, "ok": None, "error": type(exc).__name__}


def links_due(v: dict) -> list[str]:
    old = v.get("linkinfo") or {}
    since = (datetime.now(timezone.utc) - timedelta(days=LINKS_EVERY_DAYS)).date().isoformat()
    return [u for u in v.get("links") or [] if (old.get(u) or {}).get("checked", "") < since]


def check_links(data: dict, budget: float = LINKS_BUDGET) -> int:
    start, n = time.monotonic(), 0
    with httpx.Client() as http:
        for v in data["videos"]:
            # Only the links the description still has.
            if v.get("linkinfo"):
                v["linkinfo"] = {u: i for u, i in v["linkinfo"].items() if u in (v.get("links") or [])} or None
            for u in links_due(v):
                if time.monotonic() - start > budget:
                    return n
                v["linkinfo"] = {**(v.get("linkinfo") or {}), u: check_link(http, u)}
                n += 1
            if v.get("linkinfo") is None:
                v.pop("linkinfo", None)
    return n


# ---- the model's work on an episode, in parts (PLAN.md P2-3; 2026-12-06) ----
# One part per call, each small enough for the crawl's few minutes on the runner's CPU (~0.25 s a token) and saved as
# soon as it's done, so a run cut short loses one part, never the episode — before this, a whole summary (up to 3,200
# tokens) never fitted in the crawl's 240 s and the newest episode was started over on every crawl.
# Summary (`ai`, SUMMARY_V; the site's shape is unchanged): notes from the transcript when there is one (a few chunks
# per run, kept in the transcript's file) → core (title, summary, points, category) → chapters → story → extras
# (quotes, names, takeaways, teaser). Study tools (`study`, STUDY_V), from the summary and the same sources: words
# (terms, what to know first, level) → quiz → cards (flashcards) → map (a concept map, questions to think about).
# Every Latin word the model writes must be in what it was given; a part that fails twice is skipped, not retried.
SUMMARY_V = 2  # 2: a longer write-up, more points, chapter descriptions, quotes, names, takeaways, a teaser script
STUDY_V = 1
VIDEOS_BUDGET = float(os.getenv("VIDEOS_BUDGET", "270"))
CATEGORIES = ["مقاله‌خوانی", "تکنیک‌های مدل", "ایجنت و ابزار", "رباتیک", "گفتگو و مهمان", "لایو", "مهارت و مسیر شغلی", "خبر و تحلیل"]
LEVELS = ["مبتدی", "متوسط", "پیشرفته"]
CHUNK = 3500
NOTES_MAX = 14  # chunks of the transcript read (~50 minutes of talk)
SUMMARY_PARTS = ["core", "chapters", "story", "extras"]
STUDY_PARTS = ["words", "quiz", "cards", "map"]
_STR_LIST = lambda lo, hi: {"type": "array", "items": {"type": "string"}, "minItems": lo, "maxItems": hi}  # noqa: E731
_obj = lambda props: {"type": "object", "properties": props, "required": list(props), "additionalProperties": False}  # noqa: E731

NOTES_SCHEMA = _obj({"notes": {"type": "array", "items": {"type": "string"}, "maxItems": 8}})
NOTES_SYSTEM = """بخشی از زیرنویس یک ویدیوی فارسی یوتیوب درباره‌ی هوش مصنوعی را می‌گیری (زمان‌ها داخل [ ] آمده). نکته‌های اصلی همین بخش را با جزئیات (اسم‌ها، عددها، مثال‌ها) به فارسی معیار بنویس، هر نکته یک جمله، و زمان شروعش را اول آن بیاور، مثل «[12:30] …». فقط JSON."""
INTRO = "تو درباره‌ی یک ویدیوی یوتیوب مهرزاد صمدی (آموزش هوش مصنوعی به فارسی) می‌نویسی، به فارسی معیار و روان. فقط JSON. فقط از چیزی که در ورودی آمده بنویس؛ نام، عدد یا ادعایی از خودت اضافه نکن.\n"
PARTS: dict[str, tuple[dict, str, int]] = {
    "core": (_obj({"title": {"type": "string"}, "summary": {"type": "string"}, "points": _STR_LIST(5, 10),
                   "category": {"type": "string", "enum": CATEGORIES}}),
             INTRO + f"""title: تیتر فارسی ویدیو (۳۰ تا ۸۰ نویسه)، موضوع اصلی را بگوید.
summary: ۲ تا ۳ جمله که ویدیو درباره‌ی چیست.
points: ۶ تا ۱۰ نکته‌ی اصلی، هر کدام یک جمله‌ی مشخص (نه کلی).
category: یکی از: {"، ".join(CATEGORIES)}.""", 900),
    "chapters": (_obj({"chapters": {"type": "array", "maxItems": 24, "items": _obj({"t": {"type": "integer"}, "title": {"type": "string"}, "about": {"type": "string"}})}}),
                 INTRO + """chapters: فصل‌های ویدیو با زمان شروع به ثانیه (t)، عنوان فارسی کوتاه (title) و یک جمله درباره‌ی آن فصل (about). اگر فصل‌های خود ویدیو داده شده، همان زمان‌ها را نگه دار و عنوانشان را به فارسی برگردان. اگر نه، از زمان‌های یادداشت‌ها ۴ تا ۸ فصل بساز که اولی از ۰ شروع شود؛ اگر زمانی در ورودی نیست، فهرست خالی.""", 1100),
    "story": (_obj({"story": _STR_LIST(2, 5)}),
              INTRO + "story: ۲ تا ۵ بند، هر بند ۳ تا ۵ جمله: روایت کامل ویدیو به ترتیب، با جزئیات، اسم‌ها، عددها و مثال‌هایی که گفته شده.", 1000),
    "extras": (_obj({"quotes": _STR_LIST(0, 4), "names": _STR_LIST(0, 12), "takeaways": _STR_LIST(2, 5),
                     "teaser": _obj({"hook": {"type": "string"}, "points": _STR_LIST(3, 3), "why": {"type": "string"}})}),
               INTRO + """quotes: تا ۴ جمله‌ی به‌یادماندنی که در ویدیو گفته شده (فقط اگر در یادداشت‌های زیرنویس آمده)، به فارسی.
names: آدم‌ها، شرکت‌ها، مدل‌ها، مقاله‌ها و ابزارهایی که نامشان آمده، به همان شکل اصلی (انگلیسی اگر انگلیسی است).
takeaways: ۲ تا ۵ چیزی که بیننده می‌تواند با خودش ببرد یا امتحان کند.
teaser: برای یک ویدیوی کوتاه معرفی: hook (یک جمله‌ی گیرا که کنجکاو کند)، points (سه نکته‌ی خیلی کوتاه)، why (چرا ارزش دیدن دارد، یک جمله).""", 800),
    "words": (_obj({"terms": {"type": "array", "maxItems": 6, "items": _obj({"term": {"type": "string"}, "def": {"type": "string"}, "simple": {"type": "string"}})},
                    "prereq": _STR_LIST(0, 4), "level": {"type": "string", "enum": LEVELS}}),
              INTRO + """این ابزارها به بیننده‌ای کمک می‌کنند که پیش‌زمینه‌ی فنی ندارد.
terms: تا ۶ اصطلاح فنی مهم این ویدیو که یک بیننده‌ی عادی شاید نداند، به همان شکلی که در ورودی آمده (term)؛ def یک جمله‌ی دقیق (۳۰ تا ۱۶۰ نویسه)؛ simple توضیح خیلی ساده با یک مثال روزمره («مثل …»، ۴۰ تا ۲۲۰ نویسه). نام شرکت، آدم یا محصول اصطلاح نیست.
prereq: ۰ تا ۴ چیزی که بهتر است بیننده پیش از دیدن بداند، هر کدام یک عبارت کوتاه (مثل «مدل زبانی چیست»).
level: سطح ویدیو برای بیننده: مبتدی، متوسط یا پیشرفته.""", 900),
    "quiz": (_obj({"quiz": {"type": "array", "minItems": 3, "maxItems": 5, "items": _obj({"q": {"type": "string"}, "options": _STR_LIST(3, 3), "answer": {"type": "integer"}, "why": {"type": "string"}})}}),
             INTRO + """quiz: ۴ پرسش چندگزینه‌ای برای سنجیدن فهم بیننده از مهم‌ترین نکته‌های ویدیو (نه جزئیات بی‌اهمیت). هر پرسش: q (پرسش کوتاه)، options (سه گزینه‌ی کوتاه که فقط یکی درست است)، answer (شماره‌ی گزینه‌ی درست از ۰)، why (یک جمله که چرا درست است، از روی ورودی).""", 800),
    "cards": (_obj({"cards": {"type": "array", "minItems": 3, "maxItems": 8, "items": _obj({"q": {"type": "string"}, "a": {"type": "string"}})}}),
              INTRO + """cards: ۵ تا ۸ کارت مرور (فلش‌کارت) برای به خاطر سپردن مفهوم‌های اصلی ویدیو: q یک پرسش کوتاه (مثل «Lean چیست؟»)، a پاسخ کوتاه و دقیق در یک یا دو جمله.""", 700),
    "map": (_obj({"map": _obj({"center": {"type": "string"}, "branches": {"type": "array", "minItems": 3, "maxItems": 6, "items": _obj({"name": {"type": "string"}, "leaves": _STR_LIST(1, 4)})}}),
                  "ask": _STR_LIST(2, 4)}),
            INTRO + """map: نقشه‌ی مفهومی ویدیو: center (موضوع اصلی در ۲ تا ۶ کلمه)، branches (۳ تا ۶ شاخه به ترتیب ویدیو، name هر شاخه ۲ تا ۶ کلمه، leaves هر شاخه ۱ تا ۴ عبارت خیلی کوتاه از ۱ تا ۶ کلمه).
ask: ۲ تا ۴ پرسش برای فکر کردن یا گفت‌وگو بعد از دیدن ویدیو.""", 600),
}


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def source_text(v: dict, notes: list[str]) -> str:
    """What every part is given: the episode's own title, length, chapters and description, Gholam's Persian about
    it (the channel's post), and the notes from its subtitles when there are any."""
    given = "\n".join(f"{c['t']}: {c['title']}" for c in v.get("chapters") or [])
    gholam = ""
    if v.get("post"):
        try:
            post = json.loads((config.POSTS_DIR / f"{v['post']}.json").read_text("utf-8"))
            if post.get("gholam"):
                gholam = "\n".join((post.get("article") or {}).get("body") or [])
        except (OSError, ValueError):
            pass
    return "\n".join([f"عنوان ویدیو: {v.get('title')}", f"مدت: {v.get('duration') or '؟'} ثانیه",
                      *([f"فصل‌های خود ویدیو (ثانیه: عنوان):\n{given}"] if given else []),
                      f"توضیح ویدیو: {shape.clip(v.get('description') or '', 1500)}",
                      *([f"خلاصه‌ی فارسی غلام (دستیار کانال) از این ویدیو:\n{shape.clip(gholam, 1500)}"] if gholam else []),
                      *(["یادداشت‌های زیرنویس:\n" + "\n".join(notes)] if notes else [])])


def summary_text(a: dict) -> str:
    """The summary made so far, given to the later parts."""
    chaps = "\n".join(f"{c['t']}: {c['title']} — {c.get('about') or ''}" for c in a.get("chapters") or [])
    return "\n".join(x for x in [f"خلاصه: {a.get('summary') or ''}", "نکته‌ها:\n" + "\n".join(a.get("points") or []),
                                 *(["فصل‌ها:\n" + chaps] if chaps else []), *(["روایت:\n" + "\n".join(a.get("story") or [])] if a.get("story") else [])] if x.strip())


def latin_ok(text: str, known: str) -> bool:
    k = known.lower()
    return all(w.lower() in k for w in re.findall(r"[A-Za-z][A-Za-z0-9.+#-]*[A-Za-z0-9+#]", text or ""))


def tidy(part: str, a: dict, v: dict, known: str) -> Optional[dict]:
    """The part's fields that pass the checks, or None when the part as a whole fails."""
    from . import ai_more

    clean = lambda xs: [x.strip() for x in xs or [] if isinstance(x, str) and x.strip()]  # noqa: E731
    fa = lambda s, lo=0.6: ai_more.fa_share(s) >= lo  # noqa: E731
    ok = lambda s: fa(s) and latin_ok(s, known)  # noqa: E731
    if part == "core":
        points = [p for p in clean(a.get("points")) if ok(p)]
        if not (20 <= len(a.get("title", "")) <= 100 and ok(a.get("summary", "")) and ok(a.get("title", ""), ) and len(points) >= 3):
            return None
        return {"title": a["title"].strip(), "summary": a["summary"].strip(), "points": points, "category": a["category"]}
    if part == "chapters":
        dur = v.get("duration") or 10**6
        chaps = {c["t"]: (c["title"].strip(), (c.get("about") or "").strip()) for c in a.get("chapters") or []
                 if isinstance(c.get("t"), int) and 0 <= c["t"] < dur and (c.get("title") or "").strip() and latin_ok(c["title"], known)}
        # The video's own chapters are all kept, at their own times: the model's Persian title where it gave one.
        own = v.get("chapters") or []
        if own:
            chaps = {c["t"]: chaps.get(c["t"], (c["title"], "")) for c in own}
        chaps = sorted(chaps.items())
        good = len(chaps) >= 2 and chaps[0][0] == 0
        return {"chapters": [{"t": t, "title": title, **({"about": about} if about and ok(about) else {})} for t, (title, about) in chaps] if good else []}
    if part == "story":
        story = [p for p in clean(a.get("story")) if ok(p)]
        return {"story": story} if story else None
    if part == "extras":
        teaser = a.get("teaser") or {}
        return {"quotes": [q for q in clean(a.get("quotes")) if ok(q)], "names": [n for n in clean(a.get("names")) if n.lower() in known.lower()][:12],
                "takeaways": [t for t in clean(a.get("takeaways")) if ok(t)],
                "teaser": {"hook": teaser["hook"].strip(), "points": clean(teaser.get("points"))[:3], "why": (teaser.get("why") or "").strip()}
                if teaser.get("hook") and ok(teaser["hook"]) else None}
    if part == "words":
        terms, seen = [], set()
        for t in a.get("terms") or []:
            term, d, s = (t.get("term") or "").strip(), (t.get("def") or "").strip(), (t.get("simple") or "").strip()
            # The term must be said in the episode's text, as written (or in either language when it's a Latin one).
            if not term or term.lower() in seen or term.lower() not in known.lower() or not (25 <= len(d) <= 200 and ok(d)):
                continue
            seen.add(term.lower())
            terms.append({"term": term, "def": d, **({"simple": s} if 30 <= len(s) <= 260 and ok(s) and s != d else {})})
        return {"terms": terms, "prereq": [p for p in clean(a.get("prereq")) if ok(p) and len(p) <= 80][:4],
                **({"level": a["level"]} if a.get("level") in LEVELS else {})}
    if part == "quiz":
        quiz = []
        for q in a.get("quiz") or []:
            opts = clean(q.get("options"))
            if (len(opts) == 3 and len(set(opts)) == 3 and isinstance(q.get("answer"), int) and 0 <= q["answer"] < 3
                    and ok(q.get("q", "")) and all(latin_ok(o, known) for o in opts) and len(q.get("q", "")) <= 200):
                why = (q.get("why") or "").strip()
                quiz.append({"q": q["q"].strip(), "options": opts, "answer": q["answer"], **({"why": why} if why and ok(why) else {})})
        return {"quiz": quiz} if len(quiz) >= 2 else None
    if part == "cards":
        cards = [{"q": c["q"].strip(), "a": c["a"].strip()} for c in a.get("cards") or []
                 if ok(c.get("q", "")) and ok(c.get("a", "")) and len(c.get("q", "")) <= 160 and len(c.get("a", "")) <= 320]
        return {"cards": cards} if len(cards) >= 3 else None
    if part == "map":
        m = a.get("map") or {}
        short = lambda s, n=60: isinstance(s, str) and 1 < len(s.strip()) <= n and latin_ok(s, known)  # noqa: E731
        branches = [{"name": b["name"].strip(), "leaves": [l.strip() for l in b.get("leaves") or [] if short(l)][:4]}
                    for b in m.get("branches") or [] if short(b.get("name"))]
        branches = [b for b in branches if b["leaves"]]
        ask = [q for q in clean(a.get("ask")) if ok(q)][:4]
        if not short(m.get("center")) or len(branches) < 3:
            return {"ask": ask} if ask else None
        return {"map": {"center": m["center"].strip(), "branches": branches[:6]}, "ask": ask}
    return None


def next_part(v: dict) -> Optional[str]:
    """The episode's next piece of work, or None when it has everything (or is gone from YouTube)."""
    if v.get("gone"):
        return None
    a = v.get("ai") or {}
    tr = transcript(v["id"])
    fresh = a.get("v") == SUMMARY_V and not a.get("failed") and (not tr or a.get("tr"))
    if not fresh:
        # Subtitles came: their notes first (a few chunks a run), then the summary made again from them.
        if tr and tr.get("notes_upto", 0) < min(len(transcript_text(tr["segments"])), CHUNK * NOTES_MAX):
            return "notes"
        if a.get("failed") and a.get("at", "") > (datetime.now(timezone.utc) - timedelta(days=1)).isoformat(timespec="seconds"):
            return None  # tried less than a day ago
        return "core"
    if a.get("todo"):
        return a["todo"][0]
    s = v.get("study") or {}
    if s.get("v") != STUDY_V:
        return "words"
    return (s.get("todo") or [None])[0]


# Seconds each part took on the runner (ai-backfill, 2026-12-08, an episode with subtitles): reading the long input is
# most of it, so the cap-based guess was far too low (chapters: 250 s guessed, 830 s taken) and the crawl's 300 s step
# started parts it could never finish, killed with nothing saved, every run. Measured times replace these
# (`data["took"]`, kept by `summarize`).
TOOK_SEED = {"notes": 165, "core": 265, "chapters": 850, "story": 290, "extras": 415, "words": 440, "quiz": 420,
             "cards": 355, "map": 330}


def cost(part: str, took: Optional[dict] = None) -> float:
    """What a part is expected to take on the runner, in seconds: as measured (`took`), else the larger of ~0.2 s a
    token of its cap plus reading the input, and the seed above."""
    if took and part in took:
        return float(took[part])
    return max(30 + 0.2 * (600 if part == "notes" else PARTS[part][2]), TOOK_SEED.get(part, 0))


def remember(took: dict, part: str, seconds: float) -> None:
    """Keep a part's time: a slower run counts at once, a faster one lowers it slowly (one quick answer, e.g. a short
    episode, mustn't let the crawl start a part that usually takes three times as long)."""
    old = took.get(part)
    took[part] = round(seconds if old is None or seconds >= old else 0.7 * old + 0.3 * seconds)


def do_part(http: httpx.Client, v: dict, part: str, deadline: Optional[float] = None) -> bool:
    """Do one part and store it on the video. True when it changed something.

    A first answer that fails the checks is asked again (warmer) only when that fits before `deadline` (monotonic): the
    crawl's step is killed at its limit, and a retry cut short lost the first try too, every run (2026-12-08: the core
    summary, ~250 s a try, retried past the 300 s step 7 runs in 12). Instead the retry is the next run's first try
    (`v["retry"]`), which then counts as the second."""
    from . import ai

    tr = transcript(v["id"])
    if part == "notes":
        text = transcript_text(tr["segments"])
        at = tr.get("notes_upto", 0)
        try:
            got = ai.chat(http, NOTES_SYSTEM, [], text[at : at + CHUNK], NOTES_SCHEMA, name="notes", max_tokens=600)["notes"]
        except (httpx.HTTPError, ValueError, KeyError) as exc:
            if isinstance(exc, httpx.TransportError):
                raise
            print(f"  ! notes {v['id']}: {exc}")
            got = []
        tr["notes"] = (tr.get("notes") or []) + [n for n in got if isinstance(n, str) and n.strip()]
        tr["notes_upto"] = at + CHUNK
        (TRANSCRIPTS / f"{v['id']}.json").write_text(json.dumps(tr, ensure_ascii=False, indent=0) + "\n", "utf-8")
        return True
    notes = (tr or {}).get("notes") or []
    src = source_text(v, notes)
    summary_parts = part in SUMMARY_PARTS
    a = v.get("ai") or {}
    q = src if part == "core" else f"{src}\n\nخلاصه‌ای که پیش‌تر نوشته شده:\n{summary_text(a)}"
    known = q
    schema, system, max_tokens = PARTS[part]
    got = None
    temperatures = (0.4,) if v.pop("retry", None) == part else (0.1, 0.4)
    for n, temperature in enumerate(temperatures):
        if n and deadline is not None and time.monotonic() + took > deadline:
            v["retry"] = part
            print(f"  … {part} {v['id']}: no time left to ask again; next run")
            return True
        t = time.monotonic()
        try:
            answer = ai.chat(http, system, [], q, schema, name=part, temperature=temperature, max_tokens=max_tokens)
        except (httpx.HTTPError, ValueError, KeyError) as exc:
            if isinstance(exc, httpx.TransportError):
                raise
            print(f"  ! {part} {v['id']}: {exc}")
            answer = None
        took = time.monotonic() - t
        got = tidy(part, answer, v, known) if answer is not None else None
        if got is not None:
            break
        if answer is not None:
            print(f"  ! {part} {v['id']}: the answer failed the checks ({took:.0f}s)")
    if summary_parts:
        if part == "core":
            if got is None:
                v["ai"] = {**{k: val for k, val in a.items() if k != "todo"}, "v": SUMMARY_V, "failed": True, "at": now_iso()} if a.get("summary") else {"v": SUMMARY_V, "failed": True, "at": now_iso()}
                return True
            # A new summary: the study tools are made again from it.
            v["ai"] = {**got, "from": "subtitles" if notes else "description", **({"tr": True} if tr else {}), "v": SUMMARY_V, "model": ai.AI_MODEL,
                       "todo": SUMMARY_PARTS[1:]}
            v.pop("study", None)
            return True
        a = {**a, **(got or {})}
        a["todo"] = [p for p in a.get("todo") or [] if p != part]
        if not a["todo"]:
            a.pop("todo")
        v["ai"] = a
        return True
    s = v.get("study") or {}
    if s.get("v") != STUDY_V:
        s = {"v": STUDY_V, "model": ai.AI_MODEL, "todo": STUDY_PARTS[:]}
    s = {**s, **(got or {})}
    s["todo"] = [p for p in s.get("todo") or [] if p != part]
    if not got:
        s["skipped"] = sorted({*s.get("skipped", []), part})
    if not s["todo"]:
        s.pop("todo")
    v["study"] = s
    return True


def summarize(limit: int = 1, budget: float = VIDEOS_BUDGET) -> int:
    """Parts of the newest episodes' work until the budget is used (a part starts only when it can finish), at most
    `limit` episodes touched."""
    from . import ai

    data = load()
    took = data.setdefault("took", dict(TOOK_SEED))
    start, done, touched, asked = time.monotonic(), 0, set(), 0
    with httpx.Client() as http:
        for v in data["videos"]:
            if len(touched) >= limit:
                break
            # Subtitles first, so a summary can be made from them (asked again only after SUBS_RETRY_DAYS), a few a
            # run, each answer saved at once (a step cut short must not ask YouTube again for the same ones).
            if subs_due(v) and asked < SUBS_PER_RUN and time.monotonic() - start < budget / 2:
                asked += 1
                get_transcript(v)
                _save(data)
            while (part := next_part(v)) and time.monotonic() - start + cost(part, took) <= budget:
                t = time.monotonic()
                try:
                    changed = do_part(http, v, part, start + budget)
                except httpx.TransportError as exc:
                    ai.server_gone("videos", exc, 1)
                    _save(data)
                    return done
                touched.add(v["id"])
                done += 1
                if v.get("retry") != part:
                    remember(took, part, time.monotonic() - t)
                _save(data)
                if v.get("retry") == part:
                    break
                state = "failed" if (v.get("ai") or {}).get("failed") and part == "core" else ("skipped" if part in (v.get("study") or {}).get("skipped", []) else "done")
                print(f"  ✓ video {v['id']} {part}: {state} ({time.monotonic() - t:.1f}s){'' if changed else ' (no change)'}")
            if next_part(v) and time.monotonic() - start + cost(next_part(v), took) > budget:
                print(f"videos: budget of {budget:.0f}s used ({next_part(v)} of {v['id']} next)")
                break
    _save(data)
    return done


def _save(data: dict) -> None:
    VIDEOS.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", "utf-8")


def pending() -> int:
    return sum(1 for v in load()["videos"] if next_part(v))


def fetch_transcripts(pause: float = 4) -> int:
    """Subtitles for every episode without them, retry window ignored: for a machine YouTube answers. Saved as it
    goes; three refusals in a row (429, the bot check) end it, leaving the rest untouched for the next try."""
    data, n, refused = load(), 0, 0
    for v in data["videos"]:
        if transcript(v["id"]) or v.get("gone"):
            continue
        old = v.pop("subs", None)
        if get_transcript(v):
            n, refused = n + 1, 0
        elif re.search(r"429|bot|Sign in|reloaded", (v.get("subs") or {}).get("error", "")):
            refused += 1
            if old:
                v["subs"] = old
            else:
                v.pop("subs", None)
            if refused >= 3:
                print("  ! YouTube refuses: stopping here")
                break
        _save(data)
        time.sleep(pause)
    _save(data)
    return n


if __name__ == "__main__":
    args = sys.argv[1:]
    if "--pending" in args:
        print(pending())
    elif "--summarize" in args:
        summarize(int(next((a.split("=")[1] for a in args if a.startswith("--limit=")), "1")), float(os.getenv("VIDEOS_BUDGET", str(VIDEOS_BUDGET))))
    elif "--transcripts" in args:
        print(f"transcripts: {fetch_transcripts()}")
    elif "--links" in args:
        d = load()
        print(f"links checked: {check_links(d, 1e9)}")
        _save(d)
    else:
        update(network="--posts" not in args)

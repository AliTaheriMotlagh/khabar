"""Research around each story, on the runner (nothing at request time, free sources only): what else the web says
about it, so a reader can dig further from the story page («بررسی بیشتر», src/components/StoryResearch.astro).

Per story, data/research/<id>.json (its own file: the crawl's re-saves of data/posts never touch it):
- coverage: other newsrooms' articles on it (Google News RSS search on the English headline, last 7 days)
- discuss:  Hacker News threads (Algolia API: the story's own links first, then the headline)
- papers:   arXiv papers the story links to (export.arxiv.org, by id: never a fuzzy search)
- repos:    GitHub repositories the story links to (api.github.com, GITHUB_TOKEN when set)
- models:   Hugging Face models the story links to or names (a name only when the model id contains it)
- wiki:     Wikipedia's first lines on the people/companies named (exact title, no disambiguation pages; the Persian
            article when there is one), cached for 30 days in data/research/_wiki.json
- brief:    the model's «پیشینه» (background) and questions to follow up, written only from the above and checked: every
            Latin name and number it uses must be in what it read (`unsupported`), else that part is dropped.

Each source is kept when it fails (a timeout, a 429): the next run tries again. A story is looked at while it's new
(RESEARCH_DAYS) and refreshed every REFRESH_HOURS, since coverage and discussions grow over the first day or two.

    python -m pipeline.research              # due stories, newest first, until RESEARCH_BUDGET seconds are used
    python -m pipeline.research --pending    # how many are due
    python -m pipeline.research --no-ai      # the web sources only (no model server needed)
    python -m pipeline.research --id=6880    # one story, now
"""
from __future__ import annotations

import json
import os
import re
import sys
import time
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from typing import Optional
from urllib.parse import parse_qs, quote, urlparse

import httpx

from . import ai, ai_more, config

RESEARCH_V = 1
DIR = config.DATA_DIR / "research"
WIKI_CACHE = DIR / "_wiki.json"
RESEARCH_DAYS = float(os.getenv("RESEARCH_DAYS", "3"))
REFRESH_HOURS = float(os.getenv("REFRESH_HOURS", "8"))
RESEARCH_BUDGET = float(os.getenv("RESEARCH_BUDGET", "240"))
WIKI_DAYS = 30
TIMEOUT = 15
UA = {"User-Agent": "khabar-research/1.0 (+https://blog.remixt.app)"}

STOP = set("""a an the of to in on for and or with by from at as is are was be been new its it this that just now than
into over about after says said will can how why what who more most first one two vs via""".split())
WORD = re.compile(r"[A-Za-z0-9][A-Za-z0-9.+\-]*")
URL = re.compile(r"https?://[^\s<>()\"'«»]+")


# ---------------------------------------------------------------- what a story is about

def now() -> datetime:
    return datetime.now(timezone.utc)


def words(s: str) -> set[str]:
    return {w.lower().strip(".-") for w in WORD.findall(s or "") if w.lower().strip(".-") not in STOP and len(w) > 1}


def query_of(post: dict) -> str:
    """The English search for this story: the English edition's headline, else the source's title. '' without one."""
    a = post.get("ai") or {}
    q = ((a.get("en") or {}).get("title") or (post.get("article") or {}).get("source_title") or "").strip()
    q = URL.sub("", q).replace("$", "")
    q = re.sub(r"^\s*(scoop|breaking|exclusive|just in|update|new)\s*[-:–—|]\s*", "", q, flags=re.I)
    q = re.sub(r"[^\w\s.+\-'&:]", " ", q)
    return " ".join(q.split()[:14])


def names_of(post: dict) -> list[dict]:
    """The people/companies/models/products the extras found, generic words left out."""
    x = (post.get("ai") or {}).get("x") or {}
    out = []
    for e in x.get("entities") or []:
        if e.get("name_en") and e["name_en"].lower() not in ai_more.GENERIC:
            out.append(e)
    return out


def urls_of(post: dict) -> list[str]:
    """Every address the story carries: its text, Gholam's, its links and what they link to."""
    found: list[str] = []
    texts = [post.get("text") or "", (post.get("gholam") or {}).get("text") or ""]
    for l in post.get("links") or []:
        found.append(l.get("url") or "")
        texts.append(l.get("text") or "")
        found += [x if isinstance(x, str) else (x or {}).get("url", "") for x in l.get("links") or []]
    for t in texts:
        found += URL.findall(t)
    return list(dict.fromkeys(u.rstrip(".,;:!?…") for u in found if u))


def relevant(title: str, q: str, names: list[str]) -> bool:
    """A search result about this story: shares a name, or half the headline's words."""
    tw, qw = words(title), words(q)
    if any(words(n) and words(n) <= tw for n in names):
        return True
    return bool(qw) and len(tw & qw) >= max(2, min(4, len(qw) // 3))


# ---------------------------------------------------------------- the sources

def get(http: httpx.Client, url: str, **kw) -> httpx.Response:
    r = http.get(url, timeout=TIMEOUT, follow_redirects=True, headers={**UA, **kw.pop("headers", {})}, **kw)
    r.raise_for_status()
    return r


def coverage(http: httpx.Client, post: dict) -> list[dict]:
    q = query_of(post)
    if not q:
        return []
    names = [e["name_en"] for e in names_of(post)]
    own = {urlparse(u).netloc.removeprefix("www.") for u in urls_of(post)}
    # Google News first; Bing News's feed when Google refuses (it rate-limits shared addresses now and then) or finds
    # nothing about it (a long headline matches no title word for word there).
    feeds = [
        lambda: get(http, f"https://news.google.com/rss/search?q={quote(q + ' when:7d')}&hl=en-US&gl=US&ceid=US:en"),
        lambda: get(http, "https://www.bing.com/news/search", params={"q": q, "format": "rss", "setlang": "en-US", "cc": "US"}),
    ]
    out: list[dict] = []
    failed: Optional[Exception] = None
    for feed in feeds:
        try:
            out = _items(feed().content, q, names, own)
        except (httpx.HTTPError, ET.ParseError) as exc:
            failed = exc
            continue
        if out:
            return out
    if failed and not out:
        raise failed
    return out


def _items(xml: bytes, q: str, names: list[str], own: set[str]) -> list[dict]:
    out: list[dict] = []
    seen: set[str] = set()
    for item in ET.fromstring(xml).iter("item"):
        title = (item.findtext("title") or "").strip()
        src = item.find("source")
        site = (src.text or "").strip() if src is not None else ""
        home = urlparse(src.get("url") or "").netloc.removeprefix("www.") if src is not None else ""
        link = item.findtext("link") or ""
        if src is None:  # Bing: <News:Source>, and the link is a redirect carrying the article's address in `url`
            site = next(((c.text or "").strip() for c in item if c.tag.endswith("Source")), "")
            real = parse_qs(urlparse(link).query).get("url", [""])[0]
            link = real or link
            home = urlparse(link).netloc.removeprefix("www.")
        if site and title.endswith(f" - {site}"):
            title = title[: -len(site) - 3].strip()
        if not title or home in own or site in seen or not relevant(title, q, names):
            continue
        try:
            date = parsedate_to_datetime(item.findtext("pubDate") or "").astimezone(timezone.utc).isoformat()
        except (TypeError, ValueError):
            date = None
        seen.add(site)
        out.append({"title": title, "site": site or home, "url": link, "date": date})
        if len(out) >= 6:
            break
    return out


def discuss(http: httpx.Client, post: dict) -> list[dict]:
    hits: dict[str, dict] = {}
    api = "https://hn.algolia.com/api/v1/search"
    for u in [u for u in urls_of(post) if not re.search(r"//(x|twitter|t)\.(com|me)/", u)][:3]:
        r = get(http, api, params={"query": u, "restrictSearchableAttributes": "url", "tags": "story"})
        for h in r.json().get("hits", [])[:3]:
            hits[h["objectID"]] = h
    q = query_of(post)
    if q:
        since = int((datetime.fromisoformat(post["date"]) - timedelta(days=3)).timestamp())
        r = get(http, api, params={"query": q, "tags": "story", "numericFilters": f"created_at_i>{since}"})
        names = [e["name_en"] for e in names_of(post)]
        for h in r.json().get("hits", [])[:10]:
            if relevant(h.get("title") or "", q, names):
                hits.setdefault(h["objectID"], h)
    out = [
        {"title": h.get("title") or "", "url": f"https://news.ycombinator.com/item?id={h['objectID']}",
         "points": h.get("points") or 0, "comments": h.get("num_comments") or 0}
        for h in hits.values() if (h.get("points") or 0) >= 5
    ]
    return sorted(out, key=lambda h: -h["points"])[:3]


ARXIV = re.compile(r"arxiv\.org/(?:abs|pdf|html)/(\d{4}\.\d{4,5})")
ATOM = "{http://www.w3.org/2005/Atom}"


def papers(http: httpx.Client, post: dict) -> list[dict]:
    ids = list(dict.fromkeys(m for u in urls_of(post) for m in ARXIV.findall(u)))[:3]
    if not ids:
        return []
    r = get(http, "https://export.arxiv.org/api/query", params={"id_list": ",".join(ids)})
    out = []
    for e in ET.fromstring(r.content).iter(f"{ATOM}entry"):
        title = " ".join((e.findtext(f"{ATOM}title") or "").split())
        if not title or title == "Error":
            continue
        pid = (e.findtext(f"{ATOM}id") or "").rsplit("/abs/", 1)[-1]
        authors = [a.findtext(f"{ATOM}name") for a in e.iter(f"{ATOM}author")]
        out.append({
            "title": title, "url": f"https://arxiv.org/abs/{pid}", "authors": [a for a in authors if a][:3],
            "more_authors": max(0, len(authors) - 3),
            "abstract": " ".join((e.findtext(f"{ATOM}summary") or "").split())[:600],
        })
    return out


GITHUB = re.compile(r"github\.com/([\w.-]+)/([\w.-]+)")


def repos(http: httpx.Client, post: dict) -> list[dict]:
    pairs = []
    for u in urls_of(post):
        m = GITHUB.search(u)
        if m and m.group(1).lower() not in {"orgs", "sponsors", "features", "topics", "marketplace"}:
            pairs.append((m.group(1), m.group(2).removesuffix(".git")))
    token = os.getenv("GITHUB_TOKEN")
    head = {"Accept": "application/vnd.github+json", **({"Authorization": f"Bearer {token}"} if token else {})}
    out = []
    for owner, name in list(dict.fromkeys(pairs))[:3]:
        try:
            j = get(http, f"https://api.github.com/repos/{owner}/{name}", headers=head).json()
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code == 404:
                continue
            raise
        out.append({"name": j["full_name"], "url": j["html_url"], "desc": (j.get("description") or "")[:200],
                    "stars": j.get("stargazers_count") or 0, "lang": j.get("language"), "license": (j.get("license") or {}).get("spdx_id")})
    return out


HF = re.compile(r"huggingface\.co/(?!spaces/|datasets/|blog/|docs/|papers/|api/)([\w.-]+)/([\w.-]+)")


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", s.lower())


REPACK = re.compile(r"gguf|awq|gptq|mlx|bnb|exl2|[48]bit|fp8|int[48]|onnx|quant", re.I)


def models(http: httpx.Client, post: dict) -> list[dict]:
    ids = [f"{a}/{b}" for u in urls_of(post) for a, b in HF.findall(u)]
    found: dict[str, dict] = {}
    for mid in list(dict.fromkeys(ids))[:3]:
        try:
            j = get(http, f"https://huggingface.co/api/models/{mid}").json()
            found[j["id"]] = j
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code not in (401, 404):
                raise
    x = (post.get("ai") or {}).get("x") or {}
    named = [m.get("name") for m in x.get("models") or [] if m.get("name")]
    named += [e["name_en"] for e in names_of(post) if e.get("kind") == "model"]
    for name in list(dict.fromkeys(named))[:3]:
        if len(_norm(name)) < 4:
            continue
        hits = get(http, "https://huggingface.co/api/models", params={"search": name, "sort": "downloads", "limit": 5}).json()
        # The maker's own model, not a re-packaged copy (a GGUF/AWQ/MLX build of it has more downloads now and then).
        hit = next((h for h in hits if _norm(name) in _norm(h["id"].split("/")[-1]) and not REPACK.search(h["id"])), None)
        if hit:
            found.setdefault(hit["id"], hit)
    return [{"id": j["id"], "url": f"https://huggingface.co/{j['id']}", "downloads": j.get("downloads") or 0,
             "likes": j.get("likes") or 0, "task": j.get("pipeline_tag")} for j in list(found.values())[:4]]


def _wiki_page(http: httpx.Client, lang: str, title: str) -> Optional[dict]:
    r = get(http, f"https://{lang}.wikipedia.org/w/api.php", params={
        "action": "query", "format": "json", "formatversion": 2, "redirects": 1, "titles": title,
        "prop": "extracts|langlinks|pageprops", "exintro": 1, "explaintext": 1, "exsentences": 2,
        "lllang": "fa", "ppprop": "disambiguation",
    })
    pages = r.json().get("query", {}).get("pages") or []
    p = pages[0] if pages else {}
    if not p or p.get("missing") or "disambiguation" in (p.get("pageprops") or {}) or not p.get("extract"):
        return None
    return {"title": p["title"], "extract": " ".join(p["extract"].split())[:400],
            "fa": (p.get("langlinks") or [{}])[0].get("title")}


# The article's first lines must say it's that kind of thing: «Apple» alone is the fruit, «Meta» a disambiguation.
KIND_WORDS = {
    "company": r"\b(company|corporation|conglomerate|firm|startup|start-up|enterprise|laboratory|lab|organi[sz]ation|"
               r"developer|manufacturer|subsidiary|business|multinational|retailer|platform)\b",
    "person": r"\b(born|is an? [\w\s-]*?(engineer|scientist|businessman|businesswoman|entrepreneur|executive|researcher|"
              r"investor|programmer|politician|founder|economist|journalist|professor|author|psychologist))",
    "product": r"\b(software|app|application|service|chatbot|device|chip|processor|product|platform|browser|operating system|"
               r"programming language|framework|library|robot|vehicle|smartphone|model)\b",
    "model": r"\b(model|language model|chatbot|neural network|software|system|transformer|ai)\b",
}


def _candidates(name: str, kind: str) -> list[str]:
    more = {"company": [f"{name} (company)", f"{name} Inc.", f"{name} Platforms"], "person": [], "product": [f"{name} (software)"],
            "model": [f"{name} (language model)", f"{name} (chatbot)"]}
    return [name] + more.get(kind, [])


def wiki_lookup(http: httpx.Client, name: str, kind: str) -> Optional[dict]:
    for title in _candidates(name, kind):
        page = _wiki_page(http, "en", title)
        if page and re.search(KIND_WORDS.get(kind, "."), page["extract"], re.I):
            return page
    return None


def whole_sentences(text: str, limit: int) -> str:
    """Up to `limit` characters, ending where a sentence does (the first sentence whole, however long)."""
    if len(text) <= limit:
        return text
    ends = [m.end() for m in re.finditer(r"[.!?؟](?=\s|$)", text[: limit + 1])]
    if ends:
        return text[: ends[-1]].strip()
    first = re.search(r"[.!?؟](?=\s|$)", text)
    return text[: first.end()].strip() if first else text


def wiki(http: httpx.Client, post: dict, cache: dict) -> list[dict]:
    out = []
    for e in [e for e in names_of(post) if e.get("kind") in ("company", "person", "product", "model")][:4]:
        key = e["name_en"]
        hit = cache.get(key)
        if not hit or (now() - datetime.fromisoformat(hit["at"])).days >= WIKI_DAYS:
            en = wiki_lookup(http, key, e["kind"])
            item: dict = {"at": now().isoformat(timespec="seconds"), "none": en is None}
            if en:
                item.update(en=en["title"], en_text=en["extract"])
                fa = _wiki_page(http, "fa", en["fa"]) if en.get("fa") else None
                if fa:
                    item.update(fa=fa["title"], fa_text=fa["extract"])
            cache[key] = hit = item
        if hit.get("none"):
            continue
        lang, title = ("fa", hit["fa"]) if hit.get("fa") else ("en", hit["en"])
        out.append({"name": e.get("name_fa") or key, "lang": lang, "title": title,
                    "url": f"https://{lang}.wikipedia.org/wiki/{quote(title.replace(' ', '_'))}",
                    "text": whole_sentences(hit.get("fa_text") or hit.get("en_text") or "", 320)})
    return out


SOURCES = ("coverage", "discuss", "papers", "repos", "models", "wiki")


# ---------------------------------------------------------------- the model's brief

BRIEF_V = 1
BRIEF_SCHEMA = {
    "type": "object",
    "properties": {
        "background": {"type": "string"},
        "questions": {
            "type": "array", "maxItems": 3,
            "items": {"type": "object", "properties": {"q": {"type": "string"}, "search": {"type": "string"}},
                      "required": ["q", "search"], "additionalProperties": False},
        },
    },
    "required": ["background", "questions"],
    "additionalProperties": False,
}
BRIEF_SYSTEM = """تو پژوهشگر یک سایت فارسی خبرهای هوش مصنوعی هستی. یک خبر و چند منبع دیگر درباره‌ی آن می‌آید. فقط JSON بده، به فارسی معیار (نه محاوره):
- background: دو یا سه جمله پیشینه که خواننده برای فهم خبر لازم دارد (این شرکت یا آدم یا مدل کیست، پیش از این چه شده). فقط از چیزهایی که در «منابع» آمده؛ هیچ نام، عدد یا تاریخی که در خبر و منابع نیست ننویس. اگر منابع چیزی برای پیشینه ندارند، رشته‌ی خالی بده.
- questions: دو یا سه پرسش کوتاه که یک خواننده‌ی کنجکاو برای فهم بیشتر این خبر می‌پرسد و جوابش در خود خبر نیست (مثلاً «این مدل با رقیب‌هایش چه فرقی دارد؟»). برای هر کدام search: یک جستجوی کوتاه انگلیسی (۳ تا ۸ کلمه) که جوابش را در وب پیدا کند."""
BRIEF_EXAMPLES = [
    (
        "خبر: شرکت میسترال مدل تازه‌ی Mistral Medium 4 را منتشر کرد که در کدنویسی از نسخه‌ی قبلی بهتر است.\n"
        "منابع:\n- ویکی‌پدیا، Mistral AI: Mistral AI is a French artificial intelligence company founded in 2023 by former Google DeepMind and Meta researchers.",
        {
            "background": "میسترال یک شرکت فرانسوی هوش مصنوعی است که در سال ۲۰۲۳ به دست پژوهشگرانی از Google DeepMind و Meta بنیان گذاشته شد.",
            "questions": [
                {"q": "این مدل در کدنویسی با مدل‌های رقیب چه فرقی دارد؟", "search": "Mistral Medium 4 coding benchmark comparison"},
                {"q": "این مدل را از کجا و با چه هزینه‌ای می‌شود به کار برد؟", "search": "Mistral Medium 4 API pricing"},
            ],
        },
    ),
]


def brief_input(post: dict, r: dict) -> Optional[str]:
    story = ai_more.x_input(post)
    if not story:
        return None
    lines = [story, "منابع:"]
    for w in r.get("wiki") or []:
        lines.append(f"- ویکی‌پدیا، {w['title']}: {w['text']}")
    for p in r.get("papers") or []:
        lines.append(f"- مقاله‌ی arXiv، {p['title']}: {p['abstract'][:400]}")
    for g in r.get("repos") or []:
        lines.append(f"- GitHub، {g['name']}: {g['desc']}")
    # Only what stays put: other newsrooms' headlines change with every refresh, and each change would redo the brief.
    return "\n".join(lines) if len(lines) > 2 else None


LATIN_RUN = re.compile(r"[A-Za-z][A-Za-z0-9.+\-]*(?:\s+[A-Za-z0-9][A-Za-z0-9.+\-]*)*")


def unsupported(text: str, source: str) -> list[str]:
    """The Latin names and numbers in `text` that `source` never says: each a likely invention."""
    bad = [n for n in LATIN_RUN.findall(text) if not ai_more.in_text(n, source)]
    flat_src = ai_more._flat(source)
    bad += [n for n in ai_more.NUM.findall(text.translate(ai_more._DIGITS)) if n not in flat_src]
    return bad


def tidy_brief(a: dict, source: str) -> dict:
    bg = " ".join((a.get("background") or "").split())
    if bg and (len(bg) < 40 or len(bg) > 700 or ai_more.fa_share(bg) < 0.6 or unsupported(bg, source)):
        bg = ""
    qs = []
    for q in a.get("questions") or []:
        text, search = " ".join((q.get("q") or "").split()), " ".join((q.get("search") or "").split())
        if not (8 <= len(text) <= 140 and ai_more.fa_share(text) >= 0.6 and 2 <= len(search.split()) <= 10):
            continue
        if re.search(r"[؀-ۿ]", search) or len(search) > 90:
            continue
        qs.append({"q": text if text.endswith("؟") else text.rstrip(".?") + "؟", "search": search})
    return {"background": bg, "questions": qs[:3]}


def work_brief(http: httpx.Client, post: dict, r: dict) -> Optional[dict]:
    text = brief_input(post, r)
    if not text:
        return None
    stamp = {"model": ai.AI_MODEL, "v": BRIEF_V, "src": ai.input_hash(text)}
    for temperature in (0.0, 0.3):
        try:
            a = ai.chat(http, BRIEF_SYSTEM, BRIEF_EXAMPLES, text, BRIEF_SCHEMA, name="research", temperature=temperature, max_tokens=500)
        except (httpx.HTTPError, ValueError, KeyError) as exc:
            if isinstance(exc, httpx.TransportError):
                raise
            print(f"  ! brief {post['id']}: {exc}")
            continue
        out = tidy_brief(a, text)
        if out["background"] or out["questions"]:
            return {**out, **stamp}
    return {"failed": True, **stamp}


# ---------------------------------------------------------------- runs

def path(pid: int):
    return DIR / f"{pid}.json"


def load(pid: int) -> dict:
    try:
        return json.loads(path(pid).read_text("utf-8"))
    except (OSError, ValueError):
        return {}


def save(pid: int, r: dict) -> None:
    DIR.mkdir(parents=True, exist_ok=True)
    path(pid).write_text(json.dumps(r, ensure_ascii=False, indent=1) + "\n", "utf-8")


def researchable(post: dict) -> bool:
    return not post.get("digest") and bool(query_of(post) or urls_of(post))


def web_due(post: dict, r: dict) -> bool:
    if r.get("v") != RESEARCH_V or not r.get("at"):
        return True
    return (now() - datetime.fromisoformat(r["at"])).total_seconds() > REFRESH_HOURS * 3600 or bool(r.get("errors"))


def brief_due(post: dict, r: dict) -> bool:
    text = brief_input(post, r)
    b = r.get("brief") or {}
    return bool(text) and (b.get("v") != BRIEF_V or b.get("src") != ai.input_hash(text))


def todo(posts: list[dict]) -> list[dict]:
    since = now() - timedelta(days=RESEARCH_DAYS)
    keep = [p for p in posts if datetime.fromisoformat(p["date"]) >= since and researchable(p)]
    return sorted(keep, key=lambda p: p["id"], reverse=True)


def gather(http: httpx.Client, post: dict, r: dict, cache: dict) -> dict:
    """Every source again; one that fails keeps what it had and is named in `errors`."""
    errors = []
    for name in SOURCES:
        try:
            r[name] = wiki(http, post, cache) if name == "wiki" else globals()[name](http, post)
        except (httpx.HTTPError, ET.ParseError, ValueError, KeyError) as exc:
            errors.append(name)
            print(f"  ! {name} {post['id']}: {type(exc).__name__} {str(exc)[:120]}")
    r.update(v=RESEARCH_V, at=now().isoformat(timespec="seconds"), q=query_of(post), errors=errors)
    return r


def run(posts: Optional[list[dict]] = None, budget: float = RESEARCH_BUDGET, use_ai: bool = True) -> int:
    queue = todo(posts if posts is not None else ai.load_posts())
    cache = ai_more.load_json(WIKI_CACHE, {})
    start, done = time.monotonic(), 0
    with httpx.Client() as http:
        for post in queue:
            if time.monotonic() - start > budget:
                print(f"research: budget of {budget:.0f}s used")
                break
            r = load(post["id"])
            web, brief = web_due(post, r), use_ai and brief_due(post, r)
            if not web and not brief:
                continue
            t = time.monotonic()
            if web:
                gather(http, post, r, cache)
            if use_ai and brief_due(post, r):
                try:
                    r["brief"] = work_brief(http, post, r)
                except httpx.TransportError as exc:
                    ai.server_gone("research", exc, len(queue))
                    use_ai = False
            save(post["id"], r)
            done += 1
            got = ", ".join(f"{k} {len(r.get(k) or [])}" for k in SOURCES if r.get(k))
            print(f"  ✓ research {post['id']} ({time.monotonic() - t:.1f}s) {got or 'nothing'}")
    DIR.mkdir(parents=True, exist_ok=True)
    WIKI_CACHE.write_text(json.dumps(cache, ensure_ascii=False, indent=1, sort_keys=True) + "\n", "utf-8")
    return done


def pending(posts: list[dict]) -> int:
    """Stories never researched (or by an older RESEARCH_V) and briefs to write: what's worth starting the model for.
    A refresh of an older story's sources only rides along when the step runs anyway."""
    def waiting(p: dict) -> bool:
        r = load(p["id"])
        return r.get("v") != RESEARCH_V or brief_due(p, r)
    return sum(map(waiting, todo(posts)))


if __name__ == "__main__":
    args = sys.argv[1:]
    one = next((int(a.split("=")[1]) for a in args if a.startswith("--id=")), None)
    if "--pending" in args:
        print(pending(ai.load_posts()))
    elif one is not None:
        post = json.loads((config.POSTS_DIR / f"{one}.json").read_text("utf-8"))
        r = load(one)
        r.pop("at", None)
        save(one, r)
        RESEARCH_DAYS = 36500
        run([post], 1e9, "--no-ai" not in args)
    else:
        run(budget=RESEARCH_BUDGET, use_ai="--no-ai" not in args)

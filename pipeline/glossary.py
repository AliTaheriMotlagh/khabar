"""The shared glossary reviewed by the model (data/glossary.json), so a term can be explained wherever it appears.

The extras (pipeline/ai_more.py) add each new term with the explanation written *for its first story*: «ابزار» came
in as a canvas feature, «جهش» as a DNA mutation, «Fable» as a benchmark. Fine on that story, wrong anywhere else, and
some entries are everyday words or names. Each entry is asked once (GLOSSARY_V), the most used first:

- keep: a term a general reader may not know. Everyday words, and names of companies/people/products/models, are not
  (names are dropped without asking when data/entities.json knows them). Not kept → `hidden`.
- def: one general sentence, not tied to a story;
- simple: for a reader with no technical background, with an everyday comparison («مثل …»);
- en: the English term, when there is one.

Every Latin word in what the model writes must already be in the term, its English form, the old explanation or the
example sentence (no invented names). An answer that fails the checks twice leaves the entry as it was (`gfail`).
The site underlines a reviewed, kept term in every story that uses it (src/lib/terms.ts); an entry not reviewed yet
only where the model picked it for that story. Hand edits win: an entry with `gv` is never asked again.

    python -m pipeline.glossary                # until GLOSSARY_BUDGET seconds are used
    python -m pipeline.glossary --pending      # how many entries wait
    python -m pipeline.glossary --limit=N
"""
from __future__ import annotations

import json
import os
import re
import sys
import time
from collections import Counter
from typing import Optional

import httpx

from . import ai, ai_more

GLOSSARY_V = 1
GLOSSARY_BUDGET = float(os.getenv("GLOSSARY_BUDGET", "120"))
BATCH = int(os.getenv("GLOSSARY_BATCH", "3"))
GLOSSARY = ai_more.GLOSSARY

SCHEMA = {
    "type": "object",
    "properties": {
        "items": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "n": {"type": "integer"},
                    "keep": {"type": "boolean"},
                    "def": {"type": "string"},
                    "simple": {"type": "string"},
                    "en": {"type": "string"},
                },
                "required": ["n", "keep", "def", "simple", "en"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["items"],
    "additionalProperties": False,
}
SYSTEM = """تو ویراستار واژه‌نامه‌ی یک سایت خبری فارسی درباره‌ی هوش مصنوعی هستی. چند اصطلاح با شماره می‌گیری؛ هر کدام با یک جمله از خبری که در آن آمده و توضیح قبلی‌اش (که شاید فقط برای همان یک خبر درست باشد). برای هر شماره بنویس، فقط JSON:
keep: true اگر یک اصطلاح فنی یا تخصصی است که یک خواننده‌ی عادی شاید نداند (مثل «توکن»، «فاین‌تیون»، «API»، «بنچمارک»، «پنجره‌ی زمینه»). false اگر یک کلمه‌ی روزمره‌ی فارسی است که همه می‌دانند (مثل «ابزار»، «گزارش»، «تست»، «عمومی»، «مدیریت»، «جهش»)، یا نام یک شرکت، آدم، محصول یا مدل است (مثل «انویدیا»، «Gemini»).
def: یک جمله‌ی کلی و دقیق (۳۰ تا ۱۶۰ نویسه) که معنای اصطلاح را در همه‌ی خبرها بگوید، نه فقط در یک خبر.
simple: برای کسی که هیچ پیش‌زمینه‌ی فنی ندارد: ۱ یا ۲ جمله‌ی کوتاه (۴۰ تا ۲۲۰ نویسه) با یک مثال یا مقایسه از زندگی روزمره («مثل …»).
en: نام انگلیسی اصطلاح اگر دارد (مثل "Fine-tuning")، وگرنه "".
اگر keep برابر false است، def و simple را خالی بگذار. به فارسی معیار و روان بنویس؛ نام تازه‌ای از خودت نیاور."""
EXAMPLES = [
    (
        "1. «توکن» — جمله: «هزینه‌ی هر یک میلیون توکن ورودی به نصف رسید.» — توضیح قبلی: واحد محاسبه‌ی هزینه در سرویس‌های هوش مصنوعی.\n"
        "2. «ابزار» — جمله: «این ابزار به مدل اجازه می‌دهد روی بوم نقاشی کند.» — توضیح قبلی: قابلیتی که به مدل اجازه می‌دهد با بوم نقاشی تعامل کند.",
        {"items": [
            {"n": 1, "keep": True, "def": "تکه‌ای از متن، معمولاً بخشی از یک کلمه، که مدل زبانی متن را با آن می‌خواند و می‌نویسد و هزینه‌ها با آن حساب می‌شود.",
             "simple": "مدل جمله‌ها را تکه‌تکه می‌خواند، مثل وقتی که یک کلمه‌ی بلند را هجا‌به‌هجا می‌خوانیم؛ هر تکه یک توکن است.", "en": "Token"},
            {"n": 2, "keep": False, "def": "", "simple": "", "en": ""},
        ]},
    ),
]

WORD = re.compile(r"[\w؀-ۿ‌.+#-]+")
SENT = re.compile(r"[^.!؟?\n]+[.!؟?]?")


def load() -> dict:
    return ai_more.load_json(GLOSSARY, {"terms": []})


def save(g: dict) -> None:
    GLOSSARY.write_text(json.dumps(g, ensure_ascii=False, indent=1) + "\n", "utf-8")


def post_text(post: dict) -> str:
    a = post.get("article") or {}
    story = ((post.get("ai") or {}).get("story") or {})
    body = a.get("body") or story.get("body") or []
    return "\n".join([*body, a.get("why") or story.get("why") or ""])


def usage(terms: list[dict], posts: list[dict]) -> tuple[Counter, dict[str, str]]:
    """How many stories use each term (whole words, as the site matches them) and one sentence where it's used."""
    keys = {ai_more.norm(t["term"]) for t in terms}
    longest = max((len(k.split()) for k in keys), default=1)
    df: Counter = Counter()
    example: dict[str, str] = {}
    for post in sorted(posts, key=lambda p: p["id"], reverse=True):
        text = post_text(post)
        toks = [ai_more.norm(w).strip(".-") for w in WORD.findall(text)]
        found = set()
        for i in range(len(toks)):
            for n in range(1, min(longest, 6) + 1):
                k = " ".join(toks[i : i + n])
                if k in keys:
                    found.add(k)
        df.update(found)
        for k in found:
            if k not in example:
                example[k] = next((s.strip() for s in SENT.findall(text) if k in ai_more.norm(s)), "")[:240]
    return df, example


def names() -> set[str]:
    e = ai_more.load_json(ai_more.ENTITIES, {"entities": []})
    out = set()
    for x in e["entities"]:
        if x.get("hidden"):
            continue  # a word the model took for a name (GPU…): may well be a term
        for n in [x.get("name_en"), x.get("name_fa"), *(x.get("aliases") or [])]:
            if n:
                out.add(ai_more.norm(n))
    return out


def due(t: dict) -> bool:
    return "gv" not in t and "hidden" not in t


def latin_ok(text: str, known: str) -> bool:
    """Every Latin word the model wrote is in what it was given."""
    k = known.lower()
    return all(w.lower() in k for w in re.findall(r"[A-Za-z][A-Za-z0-9.+#-]*[A-Za-z0-9+#]|[A-Za-z]", text) if len(w) > 1)


def check(item: dict, t: dict, context: str) -> Optional[dict]:
    """The reviewed entry's new fields, or None when the answer fails a check."""
    if not item.get("keep"):
        return {"hidden": True}
    d = ai_more._clean(item.get("def"))
    s = ai_more._clean(item.get("simple"))
    en = ai_more._clean(item.get("en"))
    if en and (not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 .,'()+#/&-]{0,59}", en) or ai_more.fa_share(en) > 0):
        en = ""
    known = " ".join([t["term"], en, t.get("def") or "", context])
    if not (25 <= len(d) <= 200 and ai_more.fa_share(d) >= 0.6 and latin_ok(d, known)):
        return None
    out = {"def": d}
    if 30 <= len(s) <= 260 and ai_more.fa_share(s) >= 0.6 and latin_ok(s, known) and s != d:
        out["simple"] = s
    if en and en.lower() != t["term"].lower():
        out["en"] = en
    return out


def queue(g: dict, posts: list[dict]) -> tuple[list[dict], dict[str, str]]:
    """Entries waiting, the most used first; names known as entities are hidden on the spot (no question needed)."""
    todo = [t for t in g["terms"] if due(t)]
    known_names = names()
    for t in todo:
        if ai_more.norm(t["term"]) in known_names:
            t.update({"hidden": True, "gv": GLOSSARY_V, "why": "name"})
    todo = [t for t in todo if due(t)]
    df, example = usage(todo, posts)
    todo.sort(key=lambda t: -df[ai_more.norm(t["term"])])
    return todo, example


def batch_cost(n: int) -> float:
    """Seconds a batch of n may take at most: the answer's token cap at ~0.25 s a token, plus the prompt."""
    return 30 + 0.25 * (110 + 160 * n)


def run(budget: float = GLOSSARY_BUDGET, limit: Optional[int] = None) -> int:
    g = load()
    todo, example = queue(g, ai.load_posts())
    if limit is not None:
        todo = todo[:limit]
    print(f"glossary: {len(todo)} entries to review")
    start, done, i = time.monotonic(), 0, 0
    with httpx.Client() as http:
        while i < len(todo):
            # A batch of three takes ~110 s on the runner: start one only when it can finish, smaller when only a
            # smaller one fits (the crawl's 160 s holds two).
            left = budget - (time.monotonic() - start)
            size = next((n for n in range(BATCH, 0, -1) if batch_cost(n) <= left), 0)
            if not size:
                print(f"glossary: budget of {budget:.0f}s used")
                break
            batch = todo[i : i + size]
            i += size
            t0 = time.monotonic()
            answers: dict[int, dict] = {}
            for temperature in (0.0, 0.4):
                try:
                    a = ai.chat(http, SYSTEM, EXAMPLES, "\n".join(_lines(batch, example)), SCHEMA, name="glossary",
                                temperature=temperature, max_tokens=110 + 160 * len(batch))
                except httpx.TransportError as exc:
                    ai.server_gone("glossary", exc, len(todo) - i + size)
                    save(g)
                    return done
                except (httpx.HTTPError, ValueError, KeyError) as exc:
                    print(f"  ! glossary: {exc}")
                    continue
                for item in a.get("items") or []:
                    n = item.get("n")
                    if isinstance(n, int) and 1 <= n <= len(batch) and n not in answers:
                        t = batch[n - 1]
                        got = check(item, t, example.get(ai_more.norm(t["term"])) or "")
                        if got:
                            answers[n] = got
                if len(answers) == len(batch):
                    break
            for n, t in enumerate(batch, 1):
                got = answers.get(n)
                if got:
                    t.update(got)
                    t["gv"] = GLOSSARY_V
                else:
                    t.update({"gv": GLOSSARY_V, "gfail": True})
                done += 1
                print(f"  {'✓' if got else '!'} {t['term']}: {'hidden' if (got or {}).get('hidden') else (got or {}).get('def', 'failed')[:70]}")
            save(g)
            print(f"  ({time.monotonic() - t0:.1f}s)")
    save(g)
    return done


def _lines(batch: list[dict], example: dict[str, str]) -> list[str]:
    lines = []
    for i, t in enumerate(batch, 1):
        ex = example.get(ai_more.norm(t["term"])) or ""
        lines.append(f"{i}. «{t['term']}»" + (f" — جمله: «{ex}»" if ex else "") + f" — توضیح قبلی: {t.get('def') or ''}")
    return lines


def pending() -> int:
    return sum(1 for t in load()["terms"] if due(t))


if __name__ == "__main__":
    args = sys.argv[1:]
    if "--pending" in args:
        print(pending())
    else:
        limit = next((int(a.split("=")[1]) for a in args if a.startswith("--limit=")), None)
        run(float(os.getenv("GLOSSARY_BUDGET", str(GLOSSARY_BUDGET))), limit)

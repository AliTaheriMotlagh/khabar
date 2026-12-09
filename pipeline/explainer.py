"""The explainer film's direction: what is on screen while each paragraph of a story is said (the video sheet's
«توضیحی», drawn by src/scripts/explainer.ts).

A film whose narration is the story itself (Gholam's text, word for word: the same clips as the news film, /api/tts
k=film) and whose picture is directed like a motion-design explainer: per paragraph a scene — a layout (a path of
parts joined by arrows, one subject in focus, two things compared, a grid, one of the story's pictures) and at most six
pieces on it (a heading, boxes with icons, chips, a number that counts up, a Latin name, a stamp, a picture, the source
post), each brought in on the word that names it, plus a few moves (highlight, camera push, strike, tick, packets along
an arrow). The model never writes what is said, only what is shown, and every piece is checked against the text
(`tidy`): a number or a Latin name the paragraph doesn't say, a cue word it doesn't have, a label too long or in
colloquial Persian — that piece is dropped; a story with too few scenes left keeps only the news film.

Written to data/explainers/<id>.json, its own files (the crawl never touches them), redone when the story's text
changes (`src`) or the prompt does (`V`).

    python -m pipeline.explainer             (the crawl: newest important stories first, within EXPLAINER_BUDGET s)
    python -m pipeline.explainer --pending   (how many stories wait)
    python -m pipeline.explainer --id=6902   (one story, printed; for trying the prompt)
"""
from __future__ import annotations

import json
import math
import os
import re
import sys
import time
from datetime import datetime, timedelta, timezone
from typing import Optional

import httpx

from . import ai, ai_more, config

V = 1
DIR = config.DATA_DIR / "explainers"
BUDGET = float(os.getenv("EXPLAINER_BUDGET", "200"))
DAYS = float(os.getenv("EXPLAINER_DAYS", "3"))  # the crawl; the backfill passes --all (stories of the last 14 days)
ALL_DAYS = 14

LAYOUTS = ["path", "focus", "compare", "grid", "figure"]
KINDS = ["heading", "box", "chip", "number", "name", "stamp", "image", "source"]
ICONS = ["none", "user", "company", "model", "chip", "money", "chart", "doc", "code", "globe", "lock", "bolt", "clock",
         "data", "robot", "device"]
TONES = ["plain", "accent", "ok", "bad"]
ACTS = ["highlight", "focus", "strike", "check", "flow"]
# The longest text a kind may have (characters): the picture is calm and large, a label is not a sentence.
CAP = {"heading": 44, "box": 26, "chip": 26, "number": 18, "name": 30, "stamp": 16, "image": 2, "source": 0}
SUB_CAP = 34
MAX_ELS = 6
MAX_ACTS = 3

_str = {"type": "string"}
SCHEMA = {
    "type": "object",
    "properties": {
        "scenes": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "p": {"type": "integer"},
                    "layout": {"type": "string", "enum": LAYOUTS},
                    "els": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "kind": {"type": "string", "enum": KINDS},
                                "text": _str,
                                "sub": _str,
                                "icon": {"type": "string", "enum": ICONS},
                                "tone": {"type": "string", "enum": TONES},
                                "at": _str,
                            },
                            "required": ["kind", "text", "sub", "icon", "tone", "at"],
                            "additionalProperties": False,
                        },
                    },
                    "acts": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {"do": {"type": "string", "enum": ACTS}, "target": {"type": "integer"}, "at": _str},
                            "required": ["do", "target", "at"],
                            "additionalProperties": False,
                        },
                    },
                },
                "required": ["p", "layout", "els", "acts"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["scenes"],
    "additionalProperties": False,
}

SYSTEM = """تو کارگردان فیلم‌های توضیحی کوتاه یک سایت خبری فارسی درباره‌ی هوش مصنوعی هستی. متن خبر، کلمه به کلمه، روایت فیلم است و یک صدا آن را می‌خواند؛ تو فقط تعیین می‌کنی هنگام خواندن هر بند چه چیزی روی صفحه بیاید، مثل یک ویدیوی موشن‌گرافیک آرام و دقیق. فقط JSON بده.

ورودی: بندهای خبر با شماره؛ [0] تیتر است. برای هر بند یک صحنه بساز (scenes)، به ترتیب شماره:
- p: شماره‌ی بند.
- layout: چیدمان صحنه، یکی از:
  path = مسیر: ۲ تا ۴ جعبه (box) پشت سر هم که با فلش به هم وصل می‌شوند (مراحل یک کار، از کجا به کجا)
  focus = یک چیز اصلی بزرگ (عدد، نام، تیتر) و حداکثر سه چیز کوچک کنارش
  compare = دو چیز روبه‌روی هم (قبل و بعد، این و رقیبش): دو عنصر اول دو طرف‌اند
  grid = دو تا چهار چیز هم‌وزن (چند قابلیت، چند عدد)
  figure = یکی از تصویرهای خبر (image) و حداکثر دو چیز کنارش
- els: ۱ تا ۶ عنصر، به ترتیب ظاهر شدن:
  heading: عبارت کوتاه (حداکثر ۴۰ نویسه)، پیام اصلی صحنه
  box: یک بازیگر یا بخش یا مرحله (شرکت، مدل، ابزار، کاربر)؛ text حداکثر ۲۴ نویسه، sub یک توضیح خیلی کوتاه یا خالی، icon مناسب
  chip: برچسب کوچک (حداکثر ۲۴ نویسه)
  number: عددی که در همان بند آمده، با واحدش در text (مثل «۲۳.۳ ساعت»)؛ sub چیزی که می‌شمارد
  name: نام لاتین یک شرکت، مدل یا محصول، دقیقاً همان‌طور که در متن آمده
  stamp: مهر کوتاه (حداکثر ۱۴ نویسه) مثل «رایگان»، «متن‌باز»، «رکورد»
  image: یکی از تصویرهای خبر؛ text شماره‌ی تصویر (مثل «1»)
  source: پست اصلی منبع؛ فقط در صحنه‌ی [0] یا [1]؛ text خالی
  tone: accent فقط برای موضوع اصلی صحنه؛ ok برای چیز خوب یا موفق؛ bad برای چیز بد یا شکست؛ بقیه plain.
  at: یک کلمه از متن همان بند، همان‌طور که نوشته شده؛ عنصر وقتی آن کلمه خوانده می‌شود ظاهر می‌شود.
- acts: صفر تا ۳ حرکت، هر کدام در لحظه‌ی یک کلمه از همان بند (at)؛ target شماره‌ی عنصر از ۱:
  highlight (درخشیدن)، focus (دوربین روی آن جلو می‌رود)، strike (خط خوردن چیزی که کنار گذاشته یا رد می‌شود)، check (تیک تأیید)، flow (بسته‌ها روی فلش به سمت این جعبه می‌روند؛ فقط در path)

قاعده‌ها:
- فقط چیزی که خود متن می‌گوید. هر عدد و هر نام لاتین باید عیناً در همان بند باشد. چیزی حدس نزن و اضافه نکن.
- کم و بزرگ: هر صحنه ۲ تا ۴ عنصر کافی است. عنصرها برچسب‌اند، نه جمله؛ جمله‌ی راوی را روی صفحه تکرار نکن (زیرنویس هست).
- فارسی معیار، نه محاوره (نه «رو»، «میشه»، «اومده»، «یه»).
- دو صحنه‌ی پشت سر هم یک چیدمان نداشته باشند."""

EXAMPLE_Q = """[0] تیتر: گوگل مدل Gemma 4 را با مجوز متن‌باز منتشر کرد
[1]: گوگل نسخه‌ی جدید مدل‌های بازش یعنی Gemma 4 رو منتشر کرده؛ این مدل‌ها روی یه لپ‌تاپ معمولی هم اجرا میشن و وزن‌هاشون رایگان روی هاگینگ‌فیس هست.
[2]: بزرگ‌ترین نسخه ۲۷ میلیارد پارامتر داره و طبق گزارش گوگل توی بنچمارک MMLU امتیاز ۸۱ گرفته.
[3]: کافیه مدل رو دانلود کنی، با ابزار Ollama اجراش کنی و بدون اینترنت ازش جواب بگیری.
[4] چرا مهمه؟: مدل‌های باز یعنی شرکت‌های کوچیک هم می‌تونن بدون پرداخت پول به یه API، هوش مصنوعی رو توی محصولشون بذارن.
منبع: پست X
تصویرهای خبر: 1"""

EXAMPLE_A = {"scenes": [
    {"p": 0, "layout": "focus", "els": [
        {"kind": "name", "text": "Gemma 4", "sub": "", "icon": "none", "tone": "accent", "at": "Gemma"},
        {"kind": "chip", "text": "گوگل", "sub": "", "icon": "none", "tone": "plain", "at": "گوگل"},
        {"kind": "stamp", "text": "متن‌باز", "sub": "", "icon": "none", "tone": "ok", "at": "متن‌باز"}], "acts": []},
    {"p": 1, "layout": "figure", "els": [
        {"kind": "image", "text": "1", "sub": "", "icon": "none", "tone": "plain", "at": "گوگل"},
        {"kind": "box", "text": "لپ‌تاپ معمولی", "sub": "بدون سرور", "icon": "device", "tone": "accent", "at": "لپ‌تاپ"},
        {"kind": "chip", "text": "وزن‌ها رایگان", "sub": "", "icon": "none", "tone": "ok", "at": "رایگان"}],
     "acts": [{"do": "check", "target": 2, "at": "اجرا"}]},
    {"p": 2, "layout": "grid", "els": [
        {"kind": "number", "text": "۲۷ میلیارد", "sub": "پارامتر", "icon": "none", "tone": "accent", "at": "۲۷"},
        {"kind": "number", "text": "۸۱", "sub": "امتیاز MMLU", "icon": "none", "tone": "plain", "at": "۸۱"}],
     "acts": [{"do": "focus", "target": 2, "at": "امتیاز"}]},
    {"p": 3, "layout": "path", "els": [
        {"kind": "box", "text": "دانلود مدل", "sub": "", "icon": "doc", "tone": "plain", "at": "دانلود"},
        {"kind": "box", "text": "Ollama", "sub": "اجرا روی دستگاه", "icon": "code", "tone": "accent", "at": "Ollama"},
        {"kind": "box", "text": "جواب بدون اینترنت", "sub": "", "icon": "bolt", "tone": "ok", "at": "جواب"}],
     "acts": [{"do": "flow", "target": 2, "at": "اجراش"}, {"do": "flow", "target": 3, "at": "بگیری"}]},
    {"p": 4, "layout": "compare", "els": [
        {"kind": "box", "text": "مدل باز", "sub": "در محصول خود شرکت", "icon": "model", "tone": "ok", "at": "باز"},
        {"kind": "box", "text": "پرداخت به API", "sub": "", "icon": "money", "tone": "bad", "at": "پرداخت"}],
     "acts": [{"do": "strike", "target": 2, "at": "API"}]},
]}


# ---------------------------------------------------------------- the story as the film says it

def speak(s: str) -> str:
    """A paragraph as the film says it (src/lib/posts.ts speakOf): no bullet, no links."""
    return re.sub(r"https?://\S+", "", re.sub(r"^\s*[•●▪\-–—*]\s*", "", s or "")).strip()


def parts(post: dict) -> Optional[list[tuple[str, str]]]:
    """The film's spoken parts in order, as (label, text): the headline, every paragraph, «چرا مهمه؟» — Gholam's text, or
    the model's translation when he never commented (posts.ts uses ai.story then). None for a digest or a bare share."""
    if post.get("digest"):
        return None
    art = post.get("article") or {}
    body, why = art.get("body") or [], art.get("why")
    if not (ai_more.gholam_text(post) and body):
        story = (post.get("ai") or {}).get("story") or {}
        if story.get("failed") or not story.get("body"):
            return None
        body, why = story["body"], story.get("why")
    a = post.get("ai") or {}
    title = (a.get("title") if not a.get("failed") else None) or art.get("title") or ""
    out = [("تیتر", re.sub(r"\s+", " ", title).strip())] + [("", speak(b)) for b in body if speak(b)]
    if why and speak(why):
        out.append((art.get("why_label") or "چرا مهمه؟", speak(why)))
    return out if len(out) >= 2 and out[0][1] else None


def pictures(post: dict) -> int:
    """About how many pictures the story has (posts.ts stills: the post's and its source's own, else the cover; at
    most 8). The site checks a scene's picture number against the real list and leaves out one it doesn't have."""
    own = [m for m in post.get("media") or [] if m.get("src") or m.get("poster")]
    for link in post.get("links") or []:
        own += [m for m in link.get("media") or [] if isinstance(m, dict) and (m.get("src") or m.get("poster") or m.get("url"))]
    if own:
        return min(len(own), 8)
    links = post.get("links") or []
    return 1 if (post.get("preview") or {}).get("image") or any(l.get("image") for l in links) else 0


def source_line(post: dict) -> str:
    first = (post.get("links") or [{}])[0]
    kind = first.get("kind")
    return {"tweet": "پست X", "youtube": "ویدیوی یوتیوب"}.get(kind) or ("مقاله یا صفحه" if first.get("url") else "ندارد")


def story_input(post: dict) -> Optional[str]:
    ps = parts(post)
    if not ps:
        return None
    lines = [f"[{i}] {label}: {text}" if label else f"[{i}]: {text}" for i, (label, text) in enumerate(ps)]
    return "\n".join(lines + [f"منبع: {source_line(post)}", f"تصویرهای خبر: {pictures(post)}"])


# ---------------------------------------------------------------- checks

_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩٫يك", "01234567890123456789.یک")


def word_key(w: str) -> str:
    """A word as the film's cue matching sees it (src/scripts/explainer.ts cueKey): no punctuation or ZWNJ, Persian
    letters, Latin digits, lower case."""
    w = (w or "").translate(_DIGITS).lower().replace("‌", "")
    return re.sub(r"^[«\"'(\[]+|[»\"')\],.،؛:!?؟…]+$", "", w.strip())


def words(text: str) -> list[str]:
    return [k for k in (word_key(w) for w in text.split()) if k]


def cue(at: str, text: str) -> Optional[str]:
    """The cue word, when the paragraph has it (a word of the text starts with it: «اجرا» cues «اجراش»), else None."""
    key = word_key(at)
    if not key or " " in (at or "").strip():
        return None
    return at.strip() if any(w == key or (len(key) >= 3 and w.startswith(key)) for w in words(text)) else None


NUMS = re.compile(r"\d+(?:\.\d+)?")


def numbers_said(label: str, text: str) -> bool:
    """Every number in a label is said in the paragraph."""
    said = set(NUMS.findall(text.translate(_DIGITS)))
    return all(n in said for n in NUMS.findall(label.translate(_DIGITS)))


LATIN_RUN = re.compile(r"[A-Za-z][\w.+&'/-]*(?:\s+[A-Za-z0-9][\w.+&'/-]*)*")


def latin_said(label: str, text: str) -> bool:
    """Every Latin name in a label is in the text (spaces, case and dashes aside: «GPT 6.2» = «gpt-6.2»)."""
    return all(ai_more.in_text(run, text) for run in LATIN_RUN.findall(label))


def tidy(answer: dict, ps: list[tuple[str, str]], pics: int) -> tuple[list[dict], list[str]]:
    """The scenes that pass, and what was wrong (for the log). Each piece is checked on its own: a bad one is dropped,
    not the scene; a scene with nothing left is dropped."""
    story = " ".join(t for _, t in ps)
    out: list[dict] = []
    notes: list[str] = []
    seen: set[int] = set()
    for sc in answer.get("scenes") or []:
        p = sc.get("p")
        if not isinstance(p, int) or not 0 <= p < len(ps) or p in seen:
            notes.append(f"scene p={p}: no such paragraph")
            continue
        text = ps[p][1]
        els: list[dict] = []
        index: dict[int, int] = {}  # the model's 1-based numbers → the kept pieces'
        labels: set[str] = set()
        for n, el in enumerate(sc.get("els") or [], 1):
            kind = el.get("kind")
            label = re.sub(r"\s+", " ", el.get("text") or "").strip()
            sub = re.sub(r"\s+", " ", el.get("sub") or "").strip()
            if kind == "number" and label and not NUMS.search(label.translate(_DIGITS)) and len(label) <= CAP["chip"] and not sub:
                kind = "chip"  # «ده‌ها میلیون»: a label, not a figure to count up (checked as a chip below)
            why = None
            if kind not in KINDS:
                why = "kind"
            elif kind == "image":
                label = label.translate(_DIGITS)
                why = None if label.isdigit() and 1 <= int(label) <= pics else "no such picture"
            elif kind == "source":
                label, sub = "", ""
                why = None if p <= 1 else "source after the lead"
            elif not label:
                why = "empty"
            elif len(label) > CAP[kind] or len(sub) > SUB_CAP:
                why = "too long"
            elif kind == "number" and not NUMS.search(label.translate(_DIGITS)):
                why = "a number without a number"
            elif kind == "name" and not ai_more.in_text(label, text if ai_more.fa_share(label) > 0 else story):
                # A Latin name anywhere in the story; a Persian one only as this paragraph writes it.
                why = "a name the text doesn't have"
            elif not numbers_said(label + " " + sub, text):
                why = "a number the paragraph doesn't say"
            elif not latin_said(label + " " + sub, story):
                why = "a Latin name the text doesn't have"
            elif ai.GREETING.search(label) or ai.GREETING.search(sub):
                why = "colloquial"
            elif (kind, label) in labels or (kind != "source" and len(els) >= MAX_ELS):
                why = "repeated or one too many"
            if why:
                notes.append(f"[{p}] {kind} «{label}»: {why}")
                continue
            labels.add((kind, label))
            index[n] = len(els) + 1
            item = {"kind": kind, "text": label}
            if sub and kind in ("box", "number"):
                item["sub"] = sub
            if kind == "box" and el.get("icon") in ICONS and el["icon"] != "none":
                item["icon"] = el["icon"]
            if el.get("tone") in TONES and el["tone"] != "plain":
                item["tone"] = el["tone"]
            at = cue(el.get("at") or "", text)
            if at:
                item["at"] = at
            els.append(item)
        if not els:
            notes.append(f"[{p}] nothing left")
            continue
        # One subject: the first piece marked accent keeps it.
        accent = False
        for item in els:
            if item.get("tone") == "accent":
                if accent:
                    item.pop("tone")
                accent = True
        layout = sc.get("layout") if sc.get("layout") in LAYOUTS else "focus"
        boxes = sum(1 for e in els if e["kind"] == "box")
        if layout == "path" and boxes < 2 or layout == "compare" and len(els) < 2 or layout == "figure" and not any(e["kind"] == "image" for e in els):
            layout = "grid" if len(els) >= 2 and layout != "figure" else "focus"
        acts = []
        for a in sc.get("acts") or []:
            target = index.get(a.get("target"))
            at = cue(a.get("at") or "", text)
            if a.get("do") not in ACTS or not target or not at or len(acts) >= MAX_ACTS:
                continue
            if a["do"] == "flow" and (layout != "path" or els[target - 1]["kind"] != "box"):
                continue
            acts.append({"do": a["do"], "target": target, "at": at})
        seen.add(p)
        out.append({"p": p, "layout": layout, "els": els, **({"acts": acts} if acts else {})})
    out.sort(key=lambda s: s["p"])
    return out, notes


def enough(scenes: list[dict], ps: list) -> bool:
    """A film is worth directing when at least half its parts have a scene (the rest get the engine's own: the
    paragraph's names and numbers, brought in as said)."""
    return len(scenes) >= max(1, math.ceil(len(ps) / 2))


def tokens_for(ps: list) -> int:
    return min(2000, 300 + 230 * len(ps))


def work(http: httpx.Client, post: dict) -> dict:
    ps, text = parts(post), story_input(post)
    # `n`: how many parts the film says (the site maps scenes onto its lines only when it says as many).
    base = {"v": V, "src": ai.input_hash(text or ""), "model": ai.AI_MODEL, "n": len(ps or [])}
    if not ps or not text:
        return {**base, "failed": True}
    pics = pictures(post)
    for temperature in (0.0, 0.4):
        try:
            a = ai.chat(http, SYSTEM, [(EXAMPLE_Q, EXAMPLE_A)], text, SCHEMA, name="explainer", temperature=temperature, max_tokens=tokens_for(ps))
        except (httpx.HTTPError, ValueError, KeyError) as exc:
            if isinstance(exc, httpx.TransportError):
                raise
            print(f"  … {post['id']}: {type(exc).__name__}", flush=True)
            continue
        scenes, notes = tidy(a, ps, pics)
        if notes:
            print(f"  … {post['id']}: dropped {len(notes)}: " + "; ".join(notes[:6]), flush=True)
        if enough(scenes, ps):
            return {**base, "scenes": scenes}
    return {**base, "failed": True}


# ---------------------------------------------------------------- the queue

def path_of(pid: int):
    return DIR / f"{pid}.json"


def load(pid: int) -> dict:
    try:
        return json.loads(path_of(pid).read_text("utf-8"))
    except (OSError, ValueError):
        return {}


def due(post: dict) -> bool:
    text = story_input(post)
    if not text:
        return False
    have = load(post["id"])
    return have.get("v") != V or have.get("src") != ai.input_hash(text)


def queue(posts: list[dict], everything: bool = False) -> list[dict]:
    """Stories waiting, the most important first, then the newest (a story the reader is most likely to film)."""
    since = datetime.now(timezone.utc) - timedelta(days=ALL_DAYS if everything else DAYS)
    todo = [p for p in posts if datetime.fromisoformat(p["date"]) >= since and due(p)]
    importance = lambda p: (((p.get("ai") or {}).get("x") or {}).get("importance") or 0)
    return sorted(todo, key=lambda p: (-(importance(p) >= 3), -p["id"]))


def run(everything: bool = False, budget: float = BUDGET, limit: Optional[int] = None) -> int:
    todo = queue(ai.load_posts(), everything)[:limit]
    print(f"explainer: {len(todo)} stories to direct")
    DIR.mkdir(parents=True, exist_ok=True)
    start, done = time.monotonic(), 0
    with httpx.Client() as http:
        for post in todo:
            # Started only when its longest answer still fits what's left of the budget.
            cost = ai.AI_SEC_PER_TOKEN * tokens_for(parts(post) or [])
            if time.monotonic() - start + cost > budget:
                print(f"explainer: budget of {budget:.0f}s used; {len(todo) - done} left for the next run")
                break
            t = time.monotonic()
            try:
                answer = work(http, post)
            except httpx.TransportError as exc:
                ai.server_gone("explainer", exc, len(todo) - done)
                break
            path_of(post["id"]).write_text(json.dumps(answer, ensure_ascii=False, indent=1) + "\n", "utf-8")
            done += 1
            print(f"  ✓ {post['id']} ({time.monotonic() - t:.1f}s): {'failed' if answer.get('failed') else len(answer['scenes'])} scenes", flush=True)
    return done


if __name__ == "__main__":
    args = sys.argv[1:]
    everything = "--all" in args
    one = next((int(a.split("=")[1]) for a in args if a.startswith("--id=")), None)
    if "--pending" in args:
        print(len(queue(ai.load_posts(), everything)))
    elif one:
        post = json.loads((config.POSTS_DIR / f"{one}.json").read_text("utf-8"))
        print(story_input(post))
        with httpx.Client() as http:
            print(json.dumps(work(http, post), ensure_ascii=False, indent=1))
    else:
        limit = next((int(a.split("=")[1]) for a in args if a.startswith("--limit=")), None)
        run(everything, float(os.getenv("EXPLAINER_BUDGET", "1e9" if everything else str(BUDGET))), limit)

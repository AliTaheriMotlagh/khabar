"""Mehrzad's episodes as lessons (pipeline/videos.py) and the reviewed glossary (pipeline/glossary.py): offline, no model."""
from __future__ import annotations

import json

from pipeline import glossary, videos


def test_links_complete_or_drop_youtube_shortened_ones():
    desc = ("📄 docs: https://code.claude.com/docs/en/how-c...\n"
            "💻 code: https://github.com/mehrzads/toy-harness\n"
            "paper https://journals.biologists.com/jcs/a…\nhttps://arxiv.org/abs/2501.00001.")
    known = ["https://code.claude.com/docs/en/how-claude-code-works"]
    assert videos.links(desc, known) == [
        "https://code.claude.com/docs/en/how-claude-code-works",
        "https://github.com/mehrzads/toy-harness",
        "https://arxiv.org/abs/2501.00001",
    ]
    # Without the post's links a shortened one is left out, never shown broken.
    assert videos.links(desc) == ["https://github.com/mehrzads/toy-harness", "https://arxiv.org/abs/2501.00001"]


def test_vtt_segments_join_lines_and_drop_rolling_repeats():
    vtt = ("WEBVTT\nKind: captions\nLanguage: fa\n\n"
           "00:00:01.000 --> 00:00:03.000\nسلام به همه\n\n"
           "00:00:03.000 --> 00:00:05.000\nسلام به همه\n\n"
           "00:00:04.000 --> 00:00:06.000\nسلام به همه امروز درباره‌ی Lean\n\n"
           "00:00:20.000 --> 00:00:22.000\n<c>اثبات</c> می‌کنیم.\n\n"
           "00:00:23.000 --> 00:00:24.000\nبعدی\n")
    segs = videos.vtt_segments(vtt)
    assert segs == [[1, "سلام به همه امروز درباره‌ی Lean"], [20, "اثبات می‌کنیم."], [23, "بعدی"]]
    assert videos.transcript_text(segs).startswith("[0:01] سلام")


def _video(**kw):
    return {"id": "abc", "title": "54. Math [Persian]", "duration": 600, "chapters": [{"t": 0, "title": "Intro"}, {"t": 300, "title": "Lean"}], **kw}


def test_next_part_walks_summary_then_study(tmp_path, monkeypatch):
    monkeypatch.setattr(videos, "TRANSCRIPTS", tmp_path)
    v = _video()
    assert videos.next_part(v) == "core"
    v["ai"] = {"v": videos.SUMMARY_V, "summary": "x", "todo": ["chapters", "story", "extras"]}
    assert videos.next_part(v) == "chapters"
    v["ai"].pop("todo")
    assert videos.next_part(v) == "words"  # an old summary without study tools
    v["study"] = {"v": videos.STUDY_V, "todo": ["map"]}
    assert videos.next_part(v) == "map"
    v["study"].pop("todo")
    assert videos.next_part(v) is None
    # Subtitles arrive: notes first, then the summary again from them.
    (tmp_path / "abc.json").write_text(json.dumps({"id": "abc", "segments": [[0, "سلام"], [40, "Lean"]]}), "utf-8")
    assert videos.next_part(v) == "notes"
    t = json.loads((tmp_path / "abc.json").read_text("utf-8"))
    t["notes_upto"] = 10**6
    (tmp_path / "abc.json").write_text(json.dumps(t), "utf-8")
    assert videos.next_part(v) == "core"
    v["ai"]["tr"] = True
    assert videos.next_part(v) is None


def test_failed_summary_waits_a_day(tmp_path, monkeypatch):
    monkeypatch.setattr(videos, "TRANSCRIPTS", tmp_path)
    v = _video(ai={"v": videos.SUMMARY_V, "failed": True, "at": videos.now_iso()})
    assert videos.next_part(v) is None
    v["ai"]["at"] = "2020-01-01T00:00:00+00:00"
    assert videos.next_part(v) == "core"


def test_tidy_checks_each_part():
    v = _video()
    known = "Lean و Mathlib — اثبات ریاضی با Lean"
    # Chapters: every own chapter kept at its time, the model's Persian title where it gave one.
    got = videos.tidy("chapters", {"chapters": [{"t": 300, "title": "زبان Lean", "about": "اثبات‌ها با Lean نوشته می‌شوند."}, {"t": 999, "title": "بیرون", "about": ""}]}, v, known)
    assert got == {"chapters": [{"t": 0, "title": "Intro"}, {"t": 300, "title": "زبان Lean", "about": "اثبات‌ها با Lean نوشته می‌شوند."}]}
    # Words: a term must be in the input; an invented Latin name sinks its line.
    words = videos.tidy("words", {"terms": [
        {"term": "Lean", "def": "زبانی برای نوشتن اثبات‌های ریاضی که درستی هر قدم را بررسی می‌کند.", "simple": "مثل معلمی سخت‌گیر که هر خط را چک می‌کند تا اشتباهی نماند."},
        {"term": "Coq", "def": "یک زبان دیگر برای اثبات‌های ریاضی که در ویدیو نیامده است.", "simple": ""},
        {"term": "اثبات", "def": "استدلالی که با Isabelle درستی یک گزاره را نشان می‌دهد و همه می‌پذیرند.", "simple": ""},
    ], "prereq": ["ریاضی پایه"], "level": "متوسط"}, v, known)
    assert [t["term"] for t in words["terms"]] == ["Lean"] and words["level"] == "متوسط" and words["prereq"] == ["ریاضی پایه"]
    # Quiz: three distinct options, a valid answer; fewer than two good questions fails the part.
    q = {"q": "Lean برای چیست؟", "options": ["اثبات", "نقاشی", "موسیقی"], "answer": 0, "why": "چون Lean اثبات را بررسی می‌کند."}
    assert len(videos.tidy("quiz", {"quiz": [q, q | {"answer": 5}, q]}, v, known)["quiz"]) == 2
    assert videos.tidy("quiz", {"quiz": [q]}, v, known) is None
    # Map: at least three branches with leaves, else only the questions are kept.
    m = {"center": "ریاضی و Lean", "branches": [{"name": f"شاخه {i}", "leaves": ["برگ"]} for i in range(3)]}
    assert len(videos.tidy("map", {"map": m, "ask": ["چرا؟"]}, v, known)["map"]["branches"]) == 3
    assert videos.tidy("map", {"map": {**m, "branches": m["branches"][:2]}, "ask": ["چرا؟"]}, v, known) == {"ask": ["چرا؟"]}


def test_do_part_keeps_progress_and_skips_failures(tmp_path, monkeypatch):
    from pipeline import ai

    monkeypatch.setattr(videos, "TRANSCRIPTS", tmp_path)
    answers = {"core": {"title": "ریاضی با هوش مصنوعی و زبان Lean برای اثبات", "summary": "درباره‌ی اثبات ریاضی با Lean.", "points": ["یک", "دو", "سه"], "category": "تکنیک‌های مدل"},
               "words": {"terms": [], "prereq": [], "level": "مبتدی"}, "quiz": {"quiz": []}}
    monkeypatch.setattr(ai, "chat", lambda http, system, ex, q, schema, name, **kw: answers[name])
    v = _video(description="Lean")
    assert videos.do_part(None, v, "core")
    assert v["ai"]["todo"] == ["chapters", "story", "extras"] and v["ai"]["from"] == "description"
    v["ai"].pop("todo")
    assert videos.do_part(None, v, "words") and v["study"]["todo"] == ["quiz", "cards", "map"]
    assert videos.do_part(None, v, "quiz")  # fails its checks twice: skipped, not retried
    assert v["study"]["todo"] == ["cards", "map"] and v["study"]["skipped"] == ["quiz"]


def test_glossary_check():
    t = {"term": "توکن", "def": "واحد هزینه"}
    good = {"keep": True, "def": "تکه‌ای از متن که مدل زبانی با آن می‌خواند و می‌نویسد.", "simple": "مثل هجاهای یک کلمه که جدا جدا خوانده می‌شوند.", "en": "Token"}
    assert glossary.check(good, t, "") == {"def": good["def"], "simple": good["simple"], "en": "Token"}
    assert glossary.check({**good, "keep": False}, t, "") == {"hidden": True}
    # A Latin name the model brought itself fails the definition; a bad English form is dropped.
    assert glossary.check({**good, "def": "تکه‌ای از متن که مدل GPT با آن کار می‌کند و هزینه دارد."}, t, "") is None
    assert glossary.check({**good, "def": "تکه‌ای از متن که مدل GPT با آن کار می‌کند و هزینه دارد."}, t, "هزینه‌ی GPT") is not None
    assert "en" not in glossary.check({**good, "en": "توکن"}, t, "")


def test_glossary_queue_hides_known_names_and_orders_by_use(monkeypatch):
    monkeypatch.setattr(glossary, "names", lambda: {"انویدیا"})
    g = {"terms": [{"term": "انویدیا", "def": "شرکت"}, {"term": "توکن", "def": "a"}, {"term": "بنچمارک", "def": "b"}, {"term": "قدیمی", "def": "c", "gv": 1}]}
    posts = [{"id": 1, "article": {"body": ["هزینه‌ی هر توکن کم شد. بنچمارک تازه آمد."]}}, {"id": 2, "article": {"body": ["باز هم توکن."]}}]
    todo, example = glossary.queue(g, posts)
    assert [t["term"] for t in todo] == ["توکن", "بنچمارک"]
    assert g["terms"][0]["hidden"] is True and example["توکن"].startswith("باز هم توکن")


def test_glossary_run_fits_its_batch_to_the_budget(monkeypatch):
    """The crawl's 160 s can't hold a batch of three (≤178 s): it does two instead of none."""
    g = {"terms": [{"term": w, "def": "x"} for w in ("توکن", "بنچمارک", "استنتاج")]}
    monkeypatch.setattr(glossary, "load", lambda: g)
    monkeypatch.setattr(glossary, "save", lambda g: None)
    monkeypatch.setattr(glossary, "names", lambda: set())
    monkeypatch.setattr(glossary.ai, "load_posts", lambda: [{"id": 1, "article": {"body": ["توکن بنچمارک استنتاج"]}}])
    sizes, clock = [], [0.0]
    monkeypatch.setattr(glossary.time, "monotonic", lambda: clock[0])

    def chat(http, system, examples, user, schema, **kw):
        clock[0] += 90  # a batch on the runner
        sizes.append(kw["max_tokens"])
        return {"items": [{"n": i, "keep": False} for i in range(1, 4)]}

    monkeypatch.setattr(glossary.ai, "chat", chat)
    assert glossary.run(budget=160) == 2
    assert sizes == [110 + 160 * 2]
    assert [t.get("hidden") for t in g["terms"]].count(True) == 2


def test_update_takes_whole_descriptions_from_the_feed(tmp_path, monkeypatch):
    """The list gives a shortened description; the feed the whole one: the whole one is kept, its link shown."""
    monkeypatch.setattr(videos, "VIDEOS", tmp_path / "videos.json")
    monkeypatch.setattr(videos, "from_posts", lambda: {})
    monkeypatch.setattr(videos, "check_links", lambda data, budget=0: 0)
    (tmp_path / "videos.json").write_text(json.dumps({"channel": {"url": "u", "id": "UC1"}, "checked": None, "videos": [
        {"id": "a", "title": "1. A [Persian]", "description": "docs https://x.org/do...\n"}]}), "utf-8")
    monkeypatch.setattr(videos, "from_yt_dlp", lambda known: ({"a": {"id": "a", "title": "1. A [Persian]"}, "s": {"id": "s", "title": "1. A [Persian]"}}, "UC1"))
    monkeypatch.setattr(videos, "from_rss", lambda http, cid: {"a": {"id": "a", "description": "docs https://x.org/docs/full\n"}, "short": {"id": "short", "description": "x"}})
    videos.update()
    got = {v["id"]: v for v in json.loads((tmp_path / "videos.json").read_text("utf-8"))["videos"]}
    assert got["a"]["links"] == ["https://x.org/docs/full"] and "short" not in got


def test_summarize_asks_youtube_for_a_few_subtitles_a_run(tmp_path, monkeypatch):
    monkeypatch.setattr(videos, "VIDEOS", tmp_path / "videos.json")
    monkeypatch.setattr(videos, "TRANSCRIPTS", tmp_path / "tr")
    done = {"v": videos.SUMMARY_V, "summary": "x"}
    study = {"v": videos.STUDY_V}
    (tmp_path / "videos.json").write_text(json.dumps({"channel": {}, "checked": None, "videos": [
        {"id": f"v{i}", "title": "t", "ai": done, "study": study} for i in range(6)]}), "utf-8")
    asked = []
    monkeypatch.setattr(videos, "fetch_subtitles", lambda vid: (asked.append(vid), (None, "Sign in to confirm you're not a bot"))[1])
    videos.summarize(limit=1, budget=1000)
    assert asked == ["v0", "v1"]
    saved = json.loads((tmp_path / "videos.json").read_text("utf-8"))["videos"]
    assert saved[0]["subs"]["error"].startswith("Sign in") and "subs" not in saved[2]
    asked.clear()
    videos.summarize(limit=1, budget=1000)
    assert asked == ["v2", "v3"]  # the ones already asked wait SUBS_RETRY_DAYS

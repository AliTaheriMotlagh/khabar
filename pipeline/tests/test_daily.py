"""The podcast's host lines (pipeline/daily.py) and which days still need an episode (pipeline/podcast.py missing)."""
import json
from datetime import datetime, timedelta, timezone

import pytest

from pipeline import ai, ai_more, daily, podcast

NOW = datetime(2026, 12, 23, 10, 0, tzinfo=timezone.utc)
TITLES = {
    1: "اوپن‌ای‌آی مدل تازه‌ای برای برنامه‌نویسان معرفی کرد",
    2: "انویدیا تراشه‌ی جدید مراکز داده را نشان داد",
    3: "گوگل دستیار صوتی خود را به‌روز کرد",
}


def post(i, day="2026-12-23"):
    return {"id": i, "date": f"{day}T08:00:00+00:00", "ai": {"title": TITLES.get(i, "خبر دیگری از دنیای فناوری"), "story": {"body": ["متن"]}}, "article": {"title": "", "body": ["متن"]}}


@pytest.fixture
def model(tmp_path, monkeypatch):
    calls = []
    answer = {}
    monkeypatch.setattr(daily, "DAILY_DIR", tmp_path)
    monkeypatch.setattr(ai_more, "gholam_text", lambda p: "متن")

    def chat(http, system, shots, text, schema, **kw):
        calls.append(text)
        return answer

    monkeypatch.setattr(ai, "chat", chat)
    return calls, answer, tmp_path


GOOD = {
    "intro": "سلام! امروز از اوپن‌ای‌آی و انویدیا خبرهای مهمی داریم.",
    "items": [{"id": i, "line": f"برویم سراغ خبری که توجه خیلی‌ها را جلب کرده {'؛' * i}"} for i in (1, 2, 3)],
    "outro": "ممنون که همراه ما بودید؛ متن کامل خبرها در سایت هست.",
}


def test_only_new_stories_are_asked_and_old_lines_kept(model):
    calls, answer, d = model
    answer.update(GOOD)
    first = daily.daily([post(1), post(2)], now=NOW)
    assert set(first["links"]) == {"1", "2"} and first["at"]
    assert daily.daily([post(1), post(2)], now=NOW + timedelta(hours=9)) is None  # the same stories
    assert daily.daily([post(1), post(2), post(3)], now=NOW + timedelta(minutes=5)) is None  # too soon
    later = daily.daily([post(1), post(2), post(3)], now=NOW + timedelta(hours=2))
    assert set(later["links"]) == {"1", "2", "3"}
    assert calls[-1].rstrip().endswith("شماره‌ها: 3")


def test_a_file_without_a_time_is_due(model):
    calls, answer, d = model
    answer.update(GOOD)
    (d / "2026-12-23.json").write_text(json.dumps({"day": "2026-12-23", "intro": "صبح بخیر", "links": {}, "outro": "x", "ids": [1]}), "utf-8")
    assert daily.daily([post(1), post(2)], now=NOW)["ids"] == [2, 1]


def test_timed_greeting_and_repeated_headline_are_refused(model):
    _, answer, _ = model
    answer.update({**GOOD, "intro": "صبح بخیر! امروز سه خبر مهم از هوش مصنوعی داریم.", "items": [{"id": 1, "line": TITLES[1] + "."}, GOOD["items"][1]]})
    out = daily.daily([post(1), post(2)], now=NOW)
    assert out["intro"] == daily.INTRO and set(out["links"]) == {"2"}


@pytest.mark.parametrize("s,bad", [("سلام، امروز سه خبر داریم", True), ("سلام، ۱۲ خبر", True), ("شب بخیر", True), ("ظهر شما بخیر", True), ("سلام! خبرهای امروز را بشنویم", False), (daily.INTRO, False), (daily.OUTRO, False)])
def test_timed(s, bad):
    assert bool(daily.TIMED.search(s)) == bad


def test_missing_days(tmp_path, monkeypatch):
    monkeypatch.setattr(podcast, "DIR", tmp_path)
    monkeypatch.setattr(ai_more, "gholam_text", lambda p: "متن")
    posts = [post(1, "2026-12-20"), post(2, "2026-12-22"), post(3, "2026-12-21")]
    (tmp_path / "2026-12-21.json").write_text('{"audio": {"seconds": 3}}', "utf-8")
    (tmp_path / "2026-12-22.json").write_text("{}", "utf-8")
    assert podcast.missing(posts, "2026-12-23T04:00:00") == ["2026-12-20", "2026-12-22"]
    assert podcast.missing(posts[1:2], "2026-12-23T04:00:00") == ["2026-12-22"]  # a day with no stories isn't missing

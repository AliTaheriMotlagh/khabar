"""pipeline/explainer.py, offline: the story's parts, and the checks every directed piece must pass."""
from pipeline import explainer as E

POST = {
    "id": 1, "date": "2026-12-04T08:00:00+00:00",
    "gholam": {"text": "سلام رفقا. گوگل Gemma 4 رو منتشر کرده."},
    "links": [{"kind": "tweet", "url": "https://x.com/a/status/1", "media": [{"type": "photo", "src": "https://pbs.twimg.com/a.jpg"}]}],
    "article": {
        "title": "تیتر خود متن",
        "body": ["گوگل مدل Gemma 4 رو منتشر کرده و روی لپ‌تاپ اجرا میشه https://x.com/a", "• بزرگ‌ترین نسخه ۲۷ میلیارد پارامتر داره."],
        "why": "مدل باز یعنی بدون پرداخت به API.",
        "why_label": None,
    },
    "ai": {"title": "گوگل Gemma 4 را منتشر کرد"},
}


def test_parts_are_what_the_film_says():
    ps = E.parts(POST)
    assert [label for label, _ in ps] == ["تیتر", "", "", "چرا مهمه؟"]
    assert ps[0][1] == "گوگل Gemma 4 را منتشر کرد"
    assert ps[1][1].endswith("اجرا میشه")  # the link left out, as the film says it
    assert ps[2][1].startswith("بزرگ‌ترین")  # no bullet
    assert E.pictures(POST) == 1
    assert "[3] چرا مهمه؟:" in E.story_input(POST)
    assert E.parts({**POST, "digest": True}) is None


def test_cue_words():
    assert E.cue("Gemma", "گوگل Gemma 4 رو") == "Gemma"
    assert E.cue("۲۷", "نسخه ۲۷ میلیارد") == "۲۷"
    assert E.cue("27", "نسخه ۲۷ میلیارد") == "27"  # digits compared as numbers
    assert E.cue("اجرا", "روی لپ‌تاپ اجراش کنی") == "اجرا"  # a word that starts with it
    assert E.cue("لپ‌تاپ", "روی لپتاپ") == "لپ‌تاپ"  # ZWNJ aside
    assert E.cue("ابر", "روی لپ‌تاپ") is None
    assert E.cue("دو کلمه", "دو کلمه") is None


def el(kind, text, **kw):
    return {"kind": kind, "text": text, "sub": kw.get("sub", ""), "icon": kw.get("icon", "none"), "tone": kw.get("tone", "plain"), "at": kw.get("at", "")}


def test_tidy_drops_what_the_text_doesnt_say():
    ps = E.parts(POST)
    answer = {"scenes": [
        {"p": 1, "layout": "path", "els": [
            el("box", "Gemma 4", icon="model", tone="accent", at="Gemma"),
            el("box", "لپ‌تاپ", icon="device", tone="accent", at="لپ‌تاپ"),  # a second accent: kept, plain
            el("number", "۳۰ میلیارد", at="گوگل"),  # a number the paragraph doesn't say
            el("name", "Llama 5"),  # a name the text doesn't have
            el("chip", "میشه اجرا کرد"),  # colloquial
            el("image", "3"),  # no such picture
            el("source", ""),
        ], "acts": [
            {"do": "flow", "target": 2, "at": "اجرا"},
            {"do": "check", "target": 4, "at": "گوگل"},  # its piece was dropped
            {"do": "focus", "target": 1, "at": "ابر"},  # no such word
        ]},
        {"p": 2, "layout": "path", "els": [el("number", "۲۷ میلیارد", sub="پارامتر", at="۲۷")], "acts": []},
        {"p": 2, "layout": "focus", "els": [el("heading", "تکراری")], "acts": []},  # the paragraph again
        {"p": 9, "layout": "focus", "els": [el("heading", "هیچ")], "acts": []},  # no such paragraph
        {"p": 3, "layout": "compare", "els": [el("box", "پرداخت به API", tone="bad"), el("source", "")], "acts": []},
    ]}
    scenes, notes = E.tidy(answer, ps, pics=1)
    assert [s["p"] for s in scenes] == [1, 2, 3]
    one = scenes[0]
    assert [e["text"] for e in one["els"]] == ["Gemma 4", "لپ‌تاپ", ""]
    assert one["els"][0] == {"kind": "box", "text": "Gemma 4", "icon": "model", "tone": "accent", "at": "Gemma"}
    assert "tone" not in one["els"][1]
    assert one["acts"] == [{"do": "flow", "target": 2, "at": "اجرا"}]
    # A path with one box is a focus; a compare left with one piece too (its source was after the lead).
    assert scenes[1]["layout"] == "focus" and scenes[1]["els"][0]["sub"] == "پارامتر"
    assert scenes[2]["layout"] == "focus" and len(scenes[2]["els"]) == 1
    assert any("Llama 5" in n for n in notes) and any("۳۰ میلیارد" in n for n in notes)


def test_enough_scenes():
    ps = E.parts(POST)
    assert E.enough([{"p": 0}, {"p": 1}], ps)
    assert not E.enough([{"p": 0}], ps)


def test_example_passes_its_own_checks():
    """The prompt's example must be something the checks keep whole, or the model learns to be dropped."""
    lines = E.EXAMPLE_Q.splitlines()
    ps = [("", l.split(": ", 1)[1]) for l in lines if l.startswith("[")]
    scenes, notes = E.tidy(E.EXAMPLE_A, ps, pics=1)
    assert not notes, notes
    assert len(scenes) == len(E.EXAMPLE_A["scenes"])
    assert sum(len(s.get("acts", [])) for s in scenes) == sum(len(s["acts"]) for s in E.EXAMPLE_A["scenes"])


def test_a_number_without_digits_is_a_chip_and_a_persian_name_must_be_in_its_paragraph():
    ps = [("تیتر", "تیتر"), ("", "ده‌ها میلیون نفر از آن استفاده می‌کنند و بنجامین تاد گفت")]
    answer = {"scenes": [{"p": 1, "layout": "grid", "els": [
        el("number", "ده‌ها میلیون", at="ده‌ها"),
        el("name", "بنجامین تاد"),
        el("name", "سم آلتمن"),
        el("number", "میشه زیاد"),  # a chip now, and colloquial
    ], "acts": []}]}
    scenes, notes = E.tidy(answer, ps, pics=0)
    assert [(e["kind"], e["text"]) for e in scenes[0]["els"]] == [("chip", "ده‌ها میلیون"), ("name", "بنجامین تاد")]
    assert any("colloquial" in n for n in notes)

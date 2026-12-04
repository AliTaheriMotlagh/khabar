"""pipeline/research.py, offline: what a story is searched by, which results are kept, and the brief's checks."""
import re

from pipeline import research as R

POST = {
    "id": 1, "date": "2026-12-04T08:00:00+00:00",
    "text": "MiniMax M4 is out https://huggingface.co/MiniMaxAI/MiniMax-M4 paper: https://arxiv.org/abs/2612.01234v2",
    "gholam": {"text": "کد: https://github.com/MiniMax-AI/MiniMax-M4."},
    "links": [{"url": "https://x.com/MiniMax_AI/status/1", "text": "Weights https://github.com/MiniMax-AI/MiniMax-M4"}],
    "article": {"source_title": "Scoop: MiniMax M4 tops 27 of 30 benchmarks on Huawei chip 🚀"},
    "ai": {"x": {"entities": [{"name_en": "MiniMax", "name_fa": "مینی‌مکس", "kind": "company"},
                              {"name_en": "GPU", "name_fa": "جی‌پی‌یو", "kind": "product"}]}},
}


def test_query_drops_kickers_symbols_and_links():
    assert R.query_of(POST) == "MiniMax M4 tops 27 of 30 benchmarks on Huawei chip"
    en = {**POST, "ai": {**POST["ai"], "en": {"title": "MiniMax's M4 beats rivals"}}}
    assert R.query_of(en) == "MiniMax's M4 beats rivals"


def test_names_leave_out_generic_words():
    assert [e["name_en"] for e in R.names_of(POST)] == ["MiniMax"]


def test_urls_from_text_comment_and_links_once():
    urls = R.urls_of(POST)
    assert "https://github.com/MiniMax-AI/MiniMax-M4" in urls
    assert urls.count("https://github.com/MiniMax-AI/MiniMax-M4") == 1  # Gholam's trailing dot dropped
    assert R.ARXIV.findall(" ".join(urls)) == ["2612.01234"]
    assert R.HF.findall(" ".join(urls)) == [("MiniMaxAI", "MiniMax-M4")]


def test_relevant_by_name_or_shared_words():
    q = "MiniMax M4 tops 27 of 30 benchmarks on Huawei chip"
    assert R.relevant("Why MiniMax matters", q, ["MiniMax"])
    assert R.relevant("New M4 model runs on Huawei chip", q, [])
    assert not R.relevant("Huawei earnings beat estimates", q, ["MiniMax"])


GOOGLE = b"""<rss><channel>
<item><title>MiniMax M4 runs on Huawei chips - VentureBeat</title><link>https://news.google.com/rss/articles/a</link>
<pubDate>Thu, 04 Dec 2026 07:00:00 GMT</pubDate><source url="https://venturebeat.com">VentureBeat</source></item>
<item><title>MiniMax M4 on Huawei chips, again - VentureBeat</title><link>https://news.google.com/rss/articles/b</link>
<source url="https://venturebeat.com">VentureBeat</source></item>
<item><title>Stocks close higher - Reuters</title><link>https://news.google.com/rss/articles/c</link>
<source url="https://reuters.com">Reuters</source></item>
<item><title>MiniMax M4 launch - X</title><link>https://news.google.com/rss/articles/d</link><source url="https://x.com">X</source></item>
</channel></rss>"""

BING = b"""<rss xmlns:News="https://www.bing.com/news/search?q=x&amp;format=rss"><channel>
<item><title>MiniMax M4 tops benchmarks</title><link>http://www.bing.com/news/apiclick.aspx?ref=FexRss&amp;url=https%3a%2f%2fwww.cnbc.com%2f2026%2fm4&amp;c=1</link>
<pubDate>Thu, 04 Dec 2026 07:00:00 GMT</pubDate><News:Source>CNBC</News:Source></item>
</channel></rss>"""


def test_feed_items_google_and_bing():
    q = R.query_of(POST)
    g = R._items(GOOGLE, q, ["MiniMax"], {"x.com"})
    assert [(i["site"], i["title"]) for i in g] == [("VentureBeat", "MiniMax M4 runs on Huawei chips")]  # one per site
    assert g[0]["date"].startswith("2026-12-04T07:00")
    b = R._items(BING, q, ["MiniMax"], set())
    assert b == [{"title": "MiniMax M4 tops benchmarks", "site": "CNBC", "url": "https://www.cnbc.com/2026/m4", "date": b[0]["date"]}]


def test_wikipedia_page_must_be_that_kind_of_thing():
    fruit = "An apple is a round, edible fruit produced by an apple tree."
    firm = "Apple Inc. is an American multinational technology company headquartered in Cupertino."
    assert not re.search(R.KIND_WORDS["company"], fruit, re.I)
    assert re.search(R.KIND_WORDS["company"], firm, re.I)
    assert re.search(R.KIND_WORDS["person"], "Sam Altman (born 1985) is an American entrepreneur.", re.I)
    assert R._candidates("Meta", "company")[:2] == ["Meta", "Meta (company)"]


SOURCE = "خبر: مینی‌مکس مدل MiniMax M4 را منتشر کرد.\nمنابع:\n- ویکی‌پدیا، MiniMax: MiniMax is a Chinese AI company founded in 2021 in Shanghai."


def test_unsupported_names_and_numbers():
    assert R.unsupported("مینی‌مکس در سال ۲۰۲۱ در Shanghai بنیان گذاشته شد.", SOURCE) == []
    assert R.unsupported("مینی‌مکس در سال ۲۰۱۹ بنیان گذاشته شد و Alibaba در آن سرمایه گذاشت.", SOURCE) == ["Alibaba", "2019"]


def test_tidy_brief_drops_inventions_and_bad_questions():
    a = {
        "background": "مینی‌مکس یک شرکت چینی هوش مصنوعی است که در سال ۲۰۱۹ بنیان گذاشته شد و در شانگهای است.",
        "questions": [
            {"q": "این مدل با رقیب‌هایش چه فرقی دارد", "search": "MiniMax M4 vs rivals benchmark"},
            {"q": "هزینه‌ی استفاده چقدر است؟", "search": "قیمت مدل"},
            {"q": "What is it?", "search": "MiniMax M4"},
        ],
    }
    out = R.tidy_brief(a, SOURCE)
    assert out["background"] == ""  # 2019 is nowhere in what it read
    assert out["questions"] == [{"q": "این مدل با رقیب‌هایش چه فرقی دارد؟", "search": "MiniMax M4 vs rivals benchmark"}]
    good = {**a, "background": "مینی‌مکس یک شرکت چینی هوش مصنوعی است که در سال ۲۰۲۱ در Shanghai بنیان گذاشته شد."}
    assert R.tidy_brief(good, SOURCE)["background"].startswith("مینی‌مکس")


def test_brief_input_needs_sources():
    assert R.brief_input(POST, {}) is None  # no Persian story text to work from


def test_whole_sentences_and_repackaged_models():
    t = "گوگل یک شرکت آمریکایی است. بنیان‌گذاران آن لری پیج و سرگئی برین هستند. آن‌ها در استنفورد بودند"
    assert R.whole_sentences(t, 80) == "گوگل یک شرکت آمریکایی است. بنیان‌گذاران آن لری پیج و سرگئی برین هستند."
    assert R.whole_sentences(t, 10) == "گوگل یک شرکت آمریکایی است."
    assert R.whole_sentences("short", 10) == "short"
    assert R.REPACK.search("unsloth/gemma-4-26B-A4B-it-GGUF")
    assert not R.REPACK.search("google/medgemma-27b-it")

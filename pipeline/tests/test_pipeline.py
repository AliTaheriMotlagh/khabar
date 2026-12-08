"""Offline tests for the parsers and shaping. Run: python -m pytest pipeline/tests  (or python -m pipeline.tests.test_pipeline)"""
from __future__ import annotations

from pipeline import enrich, run, shape, telegram

CHANNEL_HTML = """
<div class="tgme_channel_info">
  <div class="tgme_channel_info_header"><i class="tgme_page_photo_image"><img src="https://cdn4.telesco.pe/file/avatar.jpg"></i>
  <div class="tgme_channel_info_header_title"><span dir="auto">Future Focus with Mehrzad</span></div></div>
  <div class="tgme_channel_info_description">AI &amp; future tech</div>
  <div class="tgme_channel_info_counters"><div class="tgme_channel_info_counter"><span class="counter_value">1.2K</span> <span class="counter_type">subscribers</span></div></div>
</div>
<section class="tgme_channel_history js-message_history">
<div class="tgme_widget_message_wrap js-widget_message_wrap"><div class="tgme_widget_message text_not_supported_wrap js-widget_message" data-post="dlmehr/1500" data-view="x">
  <div class="tgme_widget_message_bubble">
    <div class="tgme_widget_message_text js-message_text" dir="auto"><a href="https://fxtwitter.com/dunyaverse/status/2112586895100449083?s=52&amp;t=F41Q" target="_blank" rel="noopener">https://fxtwitter.com/dunyaverse/status/2112586895100449083?s=52&amp;t=F41Q</a></div>
    <a class="tgme_widget_message_link_preview" href="https://fxtwitter.com/dunyaverse/status/2112586895100449083?s=52&amp;t=F41Q">
      <i class="link_preview_image" style="background-image:url('https://cdn4.telesco.pe/file/preview.jpg')"></i>
      <div class="link_preview_site_name accent_color" dir="auto">FxTwitter</div>
      <div class="link_preview_title" dir="auto">Dünya Baradari (@dunyaverse)</div>
      <div class="link_preview_description" dir="auto">Today we introduce Plato: the ring for near-silent speech.<br/><br/>Order now</div>
    </a>
    <div class="tgme_widget_message_footer compact js-message_footer"><div class="tgme_widget_message_info short js-message_info">
      <span class="tgme_widget_message_views">30</span><span class="copyonly"> views</span>
      <span class="tgme_widget_message_meta">edited <a class="tgme_widget_message_date" href="https://t.me/dlmehr/1500"><time datetime="2026-10-20T15:31:00+00:00" class="time">15:31</time></a></span>
    </div></div>
  </div>
</div></div>
<div class="tgme_widget_message_wrap js-widget_message_wrap"><div class="tgme_widget_message js-widget_message" data-post="dlmehr/1501">
  <div class="tgme_widget_message_bubble">
    <div class="tgme_widget_message_grouped_wrap"><div class="tgme_widget_message_grouped">
      <a class="tgme_widget_message_photo_wrap grouped_media_wrap" href="https://t.me/dlmehr/1501?single" style="width:300px;background-image:url('https://cdn4.telesco.pe/file/p1.jpg')"></a>
      <a class="tgme_widget_message_video_player grouped_media_wrap" href="https://t.me/dlmehr/1502?single">
        <i class="tgme_widget_message_video_thumb" style="background-image:url('https://cdn4.telesco.pe/file/v1thumb.jpg')"></i>
        <div class="tgme_widget_message_video_wrap" style="padding-top:56.25%"><video src="https://cdn4.telesco.pe/file/v1.mp4" class="tgme_widget_message_video js-message_video"></video></div>
        <time class="message_video_duration js-message_video_duration">1:16</time>
      </a>
    </div></div>
    <div class="tgme_widget_message_text js-message_text" dir="auto">Big news from <a href="https://openai.com/blog/x">OpenAI</a> today<br/>see https://example.com/a.</div>
    <div class="tgme_widget_message_footer"><span class="tgme_widget_message_views">1.4K</span>
      <a class="tgme_widget_message_date" href="https://t.me/dlmehr/1501"><time datetime="2026-10-20T16:00:00+00:00">16:00</time></a></div>
  </div>
</div></div>
</section>
"""

DISCUSSION_HTML = """
<div class="tgme_widget_message" data-post="dlmehr/1500"><div class="tgme_widget_message_text">original post</div></div>
<div class="tme_widget_discussion">
 <div class="tgme_widget_message js-widget_message" data-post-id="88">
  <div class="tgme_widget_message_author"><span class="tgme_widget_message_author_name" dir="auto">غلام</span></div>
  <div class="tgme_widget_message_reply_template js-reply_tpl"><div class="tgme_widget_message_text js-message_reply_text" dir="auto">ببین آبجی، وسط کنفرانس…</div></div>
  <div class="tgme_widget_message_text js-message_text" dir="auto">ببین آبجی، وسط کنفرانس بزرگ انویدیا در برلین چند تا معترض پریدند وسط. رئیس انویدیا خونسرد موند.<br/><br/>چرا مهمه؟ نشون میده تحریم‌ها کار نمی‌کنه.<br/>--داش غلام</div>
  <time datetime="2026-10-20T15:39:00+00:00"></time>
 </div>
</div>
"""


def test_small_preview_picture_is_marked():
    # Telegram shows a logo/avatar beside the preview text (link_preview_right_image): never a story's cover.
    html = CHANNEL_HTML.replace('class="link_preview_image"', 'class="link_preview_right_image"')
    _, posts = telegram.parse_channel_page(html)
    assert posts[0].preview["image"].endswith("preview.jpg")
    assert posts[0].preview["small"] is True


def test_channel_page():
    info, posts = telegram.parse_channel_page(CHANNEL_HTML)
    assert info["title"] == "Future Focus with Mehrzad"
    assert info["avatar"].endswith("avatar.jpg")
    assert info["subscribers"] == "1.2K"
    assert [p.id for p in posts] == [1500, 1501]

    p = posts[0]
    assert p.date.startswith("2026-10-20T15:31")
    assert p.links[0].startswith("https://fxtwitter.com/dunyaverse/status/2112586895100449083")
    assert p.preview["title"] == "Dünya Baradari (@dunyaverse)"
    assert p.preview["image"].endswith("preview.jpg")
    assert "small" not in p.preview  # a picture under the preview, not beside it

    q = posts[1]
    assert [m.type for m in q.media] == ["image", "video"]
    assert q.media[1].url.endswith("v1.mp4") and q.media[1].thumb.endswith("v1thumb.jpg") and q.media[1].duration == "1:16"
    assert q.media[1].ratio == 0.5625 and q.media[0].ratio is None
    assert "OpenAI (https://openai.com/blog/x)" in q.text
    assert q.links == ["https://openai.com/blog/x", "https://example.com/a"]


def test_gholam_comment():
    c = telegram.parse_gholam_comment(DISCUSSION_HTML)
    assert c is not None
    assert c["text"].startswith("ببین آبجی") and "رئیس انویدیا خونسرد موند" in c["text"]  # full text, not the reply preview
    assert "داش غلام" not in c["text"]
    assert c["date"] == "2026-10-20T15:39:00+00:00"
    assert telegram.parse_gholam_comment("<div class='tgme_widget_message'><div class='tgme_widget_message_text'>hi</div></div>") is None


def test_shape():
    c = telegram.parse_gholam_comment(DISCUSSION_HTML)
    paras, why, label = shape.split_gholam(c["text"])
    assert why == "نشون میده تحریم‌ها کار نمی‌کنه."
    assert label is None
    assert len(paras) == 1
    title = shape.headline(paras)
    assert title.startswith("وسط کنفرانس بزرگ انویدیا"), title
    assert not title.endswith(".")
    assert shape.tags(c["text"], title=title)[0] == "انویدیا"
    assert shape.tags("during the morning") == []  # whole-word match: no false "ring" → گجت
    assert "گجت" in shape.tags("Plato: smart glasses for near-silent speech", "یه عینک هوشمند تازه")


def test_tags_are_whole_words_and_need_more_than_a_passing_mention():
    # «فضای مجازی» is cyberspace, «اپلیکیشن» an app, «متاسفانه» "unfortunately", «اوپن‌سورس» open source.
    for text in ("فضای مجازی شلوغه", "این اپلیکیشن رو ببین", "متاسفانه نشد"):
        assert shape.tags(text, text) == [], text
    assert shape.tags("یه مدل اوپن‌سورس", "یه مدل اوپن‌سورس") == ["متن‌باز"]  # its own topic, not OpenAI's «اوپن»
    assert shape.tags("Moonshot raises concerns", "Moonshot raises concerns") == ["چین"]  # not space, not funding
    # Named in Gholam's Persian and the English source: the topic. A single comparison: not a topic.
    kimi = "Moonshot's Kimi K3.1 beats OpenAI's latest model on 6 benchmarks"
    assert shape.tags(kimi, "مون‌شات با کیمی حسابی گردوخاک کرده") == ["چین"]
    assert shape.tags("یه حفره امنیتی تو کروم", "hackers exploit a Chrome zero-day", title="حفره امنیتی کروم") == ["امنیت"]
    assert shape.tags("ربات‌های انسان‌نما", "Humanoid robots are coming", title="ربات‌ها")[0] == "رباتیک"


def test_links_are_not_topics():
    # The repo's address isn't what a math story is about.
    text = "722 papers. Has a Lean proof.\nhttps://github.com/openai/math/blob/main/a.md https://github.com/openai/math/b"
    assert "کدنویسی" not in shape.tags(text, text, title="اوپن‌ای‌آی ۷۲۲ مقاله ریاضی منتشر کرد")
    assert shape.tags("see www.apple.com/news and tesla.com", "see www.apple.com/news and tesla.com") == []


def test_side_topics_need_the_title_or_half_the_score():
    title = "Genspark یه گجت سخت‌افزاری داد بیرون"
    body = "a hardware gadget, گجت جیبی with a security chip, یه تراشه امنیتی"
    assert shape.tags(body, title=title) == ["گجت"]  # one aside about security isn't the story
    assert shape.tags("OpenAI and Anthropic both", title="OpenAI و Anthropic") == ["اوپن‌ای‌آی", "آنتروپیک"]


def test_new_topics():
    assert shape.tags("Trump signs an executive order on AI", title="ترامپ فرمان اجرایی هوش مصنوعی رو امضا کرد") == ["سیاست و قانون"]
    assert shape.tags("", title="یه مدل تولید تصویر تازه")[0] == "تصویر و ویدیو"
    assert shape.tags("", title="مدل‌های متن‌باز")[0] == "متن‌باز"
    # «آموزش» is also a model's training, and every lab is at some university.
    assert shape.tags("آموزش مدل‌ها تو دانشگاه", "آموزش مدل‌ها تو دانشگاه") == []
    assert shape.tags("research scientists did the math", "research scientists did the math") == []


def test_gholam_error_reply_is_not_a_translation():
    err = DISCUSSION_HTML.replace("ببین آبجی، وسط کنفرانس بزرگ انویدیا در برلین چند تا معترض پریدند وسط. رئیس انویدیا خونسرد موند.<br/><br/>چرا مهمه؟ نشون میده تحریم‌ها کار نمی‌کنه.",
                                  "Could not summarize that message: 503 UNAVAILABLE. {'error': {'code': 503}}")
    assert telegram.parse_gholam_comment(err) is None
    post = {"id": 5, "text": "Big news https://x.com/a/status/5", "links": [], "preview": None,
            "gholam": {"text": "Could not summarize that message: Timed out", "date": None}}
    a = run.build_article(post)
    assert not a["title"].startswith("Could not") and a["body"] == []


def test_refresh_drops_error_replies(tmp_path, monkeypatch):
    import json

    monkeypatch.setattr(run.config, "POSTS_DIR", tmp_path)
    run.save({"id": 6, "url": "u", "date": "2026-10-14T19:00:00+00:00", "text": "Big news", "links": [], "media": [],
              "preview": None, "gholam": {"text": "Could not summarize that message: 503 UNAVAILABLE"},
              "gholam_checked": "2026-10-15T00:00:00+00:00"})
    run.refresh_articles()
    post = json.loads((tmp_path / "6.json").read_text("utf-8"))
    assert post["gholam"] is None and "gholam_checked" not in post  # backfill_gholam looks once more
    assert post["article"]["title"] == "Big news"


def test_digest_has_no_tags():
    post = {"id": 1, "text": "24-hour news summary.\n1 — OpenAI, Google, Apple and Nvidia …", "digest": True, "links": []}
    assert run.build_article(post)["tags"] == []


def test_headline_is_never_cut_mid_sentence():
    long = "رفیق، بچه‌های پلتفرم ابری Railway یه آژیر خطر فوری کشیدن و اعلام کردن که توی سیستم‌هاشون تحرکات مشکوک و غیرعادی ردیابی شده. بقیه‌اش"
    assert shape.headline([long]) == "بچه‌های پلتفرم ابری Railway یه آژیر خطر فوری کشیدن و اعلام کردن که توی سیستم‌هاشون تحرکات مشکوک و غیرعادی ردیابی شده"
    clause = "بچه‌های دیپ‌مایند گوگل یه مقاله دادن بیرون و رفتن سراغ یه روش باحال" + "؛ " + "فرض کن " * 40
    assert shape.headline([clause]) == "بچه‌های دیپ‌مایند گوگل یه مقاله دادن بیرون و رفتن سراغ یه روش باحال"
    runaway = shape.headline(["کلمه " * 100])
    assert runaway.endswith("…") and len(runaway) <= shape.HEADLINE_MAX + 1


def test_tweet_regex_and_variant():
    m = enrich.TWEET_RE.search("https://fxtwitter.com/dunyaverse/status/2112586895100449083?s=52")
    assert m.group(1) == "dunyaverse" and m.group(2) == "2112586895100449083"
    v = enrich.pick_video_variant(
        {
            "url": "https://video.twimg.com/x/vid/avc1/2560x1440/big.mp4",
            "formats": [
                {"url": "https://video.twimg.com/x/pl/a.m3u8", "container": "m3u8"},
                {"url": "https://video.twimg.com/x/vid/avc1/640x360/a.mp4", "bitrate": 832000, "container": "mp4"},
                {"url": "https://video.twimg.com/x/vid/avc1/1280x720/b.mp4", "bitrate": 2176000, "container": "mp4"},
                {"url": "https://video.twimg.com/x/vid/avc1/1920x1080/c.mp4", "bitrate": 5000000, "container": "mp4"},
            ],
        }
    )
    assert v.endswith("1280x720/b.mp4")


def test_tweet_media_keeps_urls():
    items = enrich._tweet_media(
        {
            "all": [
                {"type": "photo", "url": "https://pbs.twimg.com/media/a.jpg", "width": 1200, "height": 675},
                {"type": "gif", "url": "https://video.twimg.com/g.mp4", "thumbnail_url": "https://pbs.twimg.com/g.jpg", "width": 400, "height": 400},
            ]
        }
    )
    assert items[0] == {"type": "image", "src": "https://pbs.twimg.com/media/a.jpg", "ratio": 0.5625}
    assert items[1]["src"] == "https://video.twimg.com/g.mp4" and items[1]["poster"].endswith("g.jpg") and items[1]["gif"]


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)


def test_digest_detection():
    assert run.DIGEST_RE.search("24-hour news summary.\n\n1 — Unitree unveiled H2-X")
    assert run.DIGEST_RE.search("خلاصه اخبار ۲۴ ساعت گذشته")
    assert not run.DIGEST_RE.search("OpenAI shipped a new model today")


def test_resigned_cdn_url_alone_is_not_a_change():
    from datetime import datetime, timedelta, timezone

    ago = lambda h: (datetime.now(timezone.utc) - timedelta(hours=h)).isoformat(timespec="seconds")
    old = {"id": 1, "text": "hi", "preview": {"image": "https://cdn4.telesco.pe/file/AAA"}, "updated": ago(1)}
    resigned = {**old, "preview": {"image": "https://cdn4.telesco.pe/file/BBB"}}
    stale = {**old, "updated": ago(run.config.URL_REFRESH_HOURS + 1)}
    assert not run.needs_save(dict(old), old)
    assert not run.needs_save(resigned, old)
    assert run.needs_save(resigned, old, refresh_urls=True)
    assert run.needs_save({**old, "text": "edited"}, old)
    assert run.needs_save(resigned, {})
    plain = {"id": 2, "text": "no telegram media", "updated": ago(run.config.URL_REFRESH_HOURS + 1)}
    assert not run.needs_save(dict(plain), plain, refresh_urls=True)

    # One stale post refreshes them all, so URL-only saves land on one run instead of being spread over many.
    assert not run.urls_due([old, plain, None])
    assert run.urls_due([old, stale])


def test_no_catch_all_ai_tag():
    assert "هوش مصنوعی" not in shape.tags("OpenAI's new LLM agent", "یه مدل هوش مصنوعی تازه")
    assert "اوپن‌ای‌آی" in shape.tags("OpenAI's new LLM agent", title="OpenAI's new LLM agent")


def test_backfill_checks_old_posts_once(tmp_path, monkeypatch):
    import json
    from datetime import datetime, timezone

    monkeypatch.setattr(run.config, "POSTS_DIR", tmp_path)
    base = {"url": "u", "date": "2026-10-14T19:00:00+00:00", "links": [], "media": [], "preview": None}
    fresh = datetime.now(timezone.utc).isoformat(timespec="seconds")
    run.save({**base, "id": 4, "date": fresh, "text": "https://x.com/c/status/4", "gholam": None})
    run.save({**base, "id": 1, "text": "https://x.com/a/status/1", "gholam": None})
    run.save({**base, "id": 2, "text": "https://x.com/b/status/2", "gholam": None})
    run.save({**base, "id": 3, "text": "24-hour news summary", "digest": True, "gholam": None})
    asked = []
    found = {1: {"text": "ببین رفیق، یه مدل تازه اومده. چرا مهمه؟ چون ارزونه.", "date": None}}
    monkeypatch.setattr(run.telegram, "fetch_gholam_comment", lambda http, pid: asked.append(pid) or found.get(pid))

    run.backfill_gholam(None)
    assert sorted(asked) == [1, 2], "digests and posts still polled by process() are skipped"
    one = json.loads((tmp_path / "1.json").read_text("utf-8"))
    assert one["gholam"]["text"].startswith("ببین") and one["article"]["title"].startswith("یه مدل تازه")
    assert json.loads((tmp_path / "2.json").read_text("utf-8"))["gholam_checked"]

    asked.clear()
    run.backfill_gholam(None)
    assert asked == [], "each post is only checked once"


def test_backfill_retries_a_failed_look(tmp_path, monkeypatch):
    import json

    import httpx

    monkeypatch.setattr(run.config, "POSTS_DIR", tmp_path)
    run.save({"id": 1, "url": "u", "date": "2026-10-14T19:00:00+00:00", "text": "https://x.com/a/status/1", "links": [], "media": [], "preview": None, "gholam": None})

    def blocked(http, pid):
        raise httpx.HTTPStatusError("429", request=httpx.Request("GET", "https://t.me"), response=httpx.Response(429))

    monkeypatch.setattr(run.telegram, "fetch_gholam_comment", blocked)
    run.backfill_gholam(None)
    assert "gholam_checked" not in json.loads((tmp_path / "1.json").read_text("utf-8")), "a failed look is asked again"


def test_client_waits_out_rate_limits(monkeypatch):
    import httpx

    answers = [httpx.Response(429, headers={"Retry-After": "0"}), httpx.Response(503), httpx.Response(200, text="ok")]
    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", lambda self, req: answers.pop(0))
    monkeypatch.setattr(telegram.time, "sleep", lambda s: None)
    with telegram.client() as http:
        assert http.get("https://t.me/s/dlmehr").text == "ok"
    assert not answers


def test_why_labels_are_dropped_together():
    for text in (
        "خبر.\n\nچرا مهمه؟ اهمیتش اینه که بازار داغه.",
        "خبر.\n\nاهمیتش اینه که بازار داغه.",
        "خبر.\n\n**چرا مهمه؟** بازار داغه.",
        "خبر.\n\n💡 چرا مهم است: بازار داغه.",
        "خبر.\n\nچرا مهمه؟\nبازار داغه.",  # the label on its own line
    ):
        paras, why, label = shape.split_gholam(text)
        assert (paras, why, label) == (["خبر."], "بازار داغه.", None), text
    # «چون …» answers the heading: kept.
    assert shape.split_gholam("خبر.\n\nچرا مهمه؟ چون بازار داغه.")[1] == "چون بازار داغه."


NEW_STYLE = """بچه‌های تیم ریکرسیو یه مدل ۶۵ میلیاردی دادن بیرون، اما اصل قصه معماری متفاوتیه که سوار کردن:

• با ۸۰ تا لایه و عرض ۵,۱۲۰، نسبت ابعادش شده ۶۴.  
• تکنیک Value Residuals رو پیاده کردن.

طراحی قشنگه و مهندسی پشتش تمیزه رفقا، اما باید دید زیر بار چی می‌شه."""


def test_closing_take_after_the_list():
    paras, why, label = shape.split_gholam(NEW_STYLE)
    assert label == shape.TAKEAWAY_LABEL
    assert why.startswith("طراحی قشنگه")
    assert len(paras) == 3 and paras[1].startswith("•") and not paras[1].endswith(" ")
    assert shape.headline(paras).endswith("سوار کردن")  # no trailing «:»
    # Text that goes on after the list, or a list with no lede, is all body.
    assert shape.split_gholam(NEW_STYLE + "\n\nیه پاراگراف دیگه.")[1] is None
    assert shape.split_gholam("• یک\n• دو\n\nجمع‌بندی.")[1] is None
    # No list: the last paragraph is part of the story.
    assert shape.split_gholam("خبر اول.\n\nادامه خبر.")[1:] == (None, None)


def test_article_carries_the_closing_label():
    post = {"id": 1, "text": "x", "links": [], "gholam": {"text": NEW_STYLE}}
    a = run.build_article(post)
    assert a["why_label"] == shape.TAKEAWAY_LABEL and a["why"].startswith("طراحی")
    old = run.build_article({**post, "gholam": {"text": "خبر.\n\nچرا مهمه؟ بازار داغه."}})
    assert "why_label" not in old and old["why"] == "بازار داغه."


def _msg(inner: str, pid: int = 1600) -> str:
    return (f'<div class="tgme_widget_message js-widget_message" data-post="dlmehr/{pid}"><div class="tgme_widget_message_bubble">'
            f'{inner}<a class="tgme_widget_message_date"><time datetime="2026-11-05T10:00:00+00:00"></time></a></div></div>')


def test_posts_without_text_are_kept():
    poll = _msg('<div class="tgme_widget_message_poll"><div class="tgme_widget_message_poll_question">بهترین مدل؟</div>'
                '<div class="tgme_widget_message_poll_type">Anonymous poll</div>'
                '<div class="tgme_widget_message_poll_option"><div class="tgme_widget_message_poll_option_percent">60%</div>'
                '<div class="tgme_widget_message_poll_option_text">Claude</div></div>'
                '<div class="tgme_widget_message_poll_option"><div class="tgme_widget_message_poll_option_text">Gemini</div></div></div>')
    doc = _msg('<a class="tgme_widget_message_document_wrap"><div class="tgme_widget_message_document">'
               '<div class="tgme_widget_message_document_title">paper.pdf</div>'
               '<div class="tgme_widget_message_document_extra">2.1 MB</div></div></a>', 1601)
    voice = _msg('<a class="tgme_widget_message_voice_player"><audio class="tgme_widget_message_voice" src="x.ogg"></audio></a>', 1602)
    unsupported = _msg('<div class="message_media_not_supported_wrap"><div class="message_media_not_supported">'
                       '<div class="message_media_not_supported_label">Please open Telegram to view this post</div></div></div>', 1603)
    sticker = _msg('<div class="tgme_widget_message_sticker_wrap"><i class="tgme_widget_message_sticker"></i></div>', 1604)
    _, posts = telegram.parse_channel_page(poll + doc + voice + unsupported + sticker)
    texts = {p.id: p.text for p in posts}
    assert texts[1600] == "📊 نظرسنجی: بهترین مدل؟\n• Claude\n• Gemini"
    assert texts[1601] == "📎 paper.pdf — 2.1 MB"
    assert "صوتی" in texts[1602]
    assert "تلگرام" in texts[1603]
    assert texts[1604] == ""
    # A post with its own text, media or preview is read as before.
    _, posts = telegram.parse_channel_page(CHANNEL_HTML)
    assert [p.text.startswith(("https://", "Big news")) for p in posts] == [True, True]


def test_greetings_are_not_the_headline():
    # Since November 2026 Gholam often greets before the news: the greeting is never the headline nor the story's start.
    cases = {
        "سلام و ارادت خدمت رفقا. الکساندر ونگ اعلام کرده که دستیار Muse ایمیل خودش رو داره. بقیه": "الکساندر ونگ اعلام کرده که دستیار Muse ایمیل خودش رو داره",
        "سلام رفقا! پیترو میوتی یه محوطه باستانی پیدا کرده. بقیه": "پیترو میوتی یه محوطه باستانی پیدا کرده",
        "دمتون گرم رفقا. طبق گزارش فایننشال تایمز قیمت عرضه بالا رفته. بقیه": "طبق گزارش فایننشال تایمز قیمت عرضه بالا رفته",
        "سلام به رفقای گل. مایک تالفزن از مایکروسافت خبر داده. بقیه": "مایک تالفزن از مایکروسافت خبر داده",
        "سلام و ارادت خدمت رفقا؛ مجموعه پایکا مدل تازه داده. بقیه": "مجموعه پایکا مدل تازه داده",
        "رفقا بر اساس اصلاحیه‌ای که آنتروپیک منتشر کرده حق فسخ داره. بقیه": "بر اساس اصلاحیه‌ای که آنتروپیک منتشر کرده حق فسخ داره",
        "داداش گلم، جیسون دینتر یه موزیک‌ویدیو منتشر کرده. بقیه": "جیسون دینتر یه موزیک‌ویدیو منتشر کرده",
        "و داداش گل، مؤسسه a16z یه آمار داده. بقیه": "مؤسسه a16z یه آمار داده",
        "سلام و ارادت خدمت رفقای گل. قضیه از این قراره که اندرو کوران گفته جدول زمانی جلو افتاده. بقیه": "اندرو کوران گفته جدول زمانی جلو افتاده",
        "رفقا خبر رسیده که سرویس Fireworks هک شده. بقیه": "سرویس Fireworks هک شده",
        "رفقا دم همگی گرم، تیم کدکس یه حال اساسی داده. بقیه": "تیم کدکس یه حال اساسی داده",
    }
    for text, title in cases.items():
        paras, _, _ = shape.split_gholam(text)
        assert shape.headline(paras) == title, text
        assert paras[0].startswith(title), paras[0]
    # A greeting alone on its line goes with its paragraph.
    paras, _, _ = shape.split_gholam("سلام و ارادت خدمت رفقا.\n\nطبق پستی که اندرو کوران منتشر کرده، خبر مهمیه.")
    assert paras == ["طبق پستی که اندرو کوران منتشر کرده، خبر مهمیه."]


def test_opener_keeps_the_news():
    # Words that only look like a greeting stay: «سلامت» (health), «طرف» (the guy), «به گفته…», «احترام به…».
    for text in ("سلامت روان کاربرا مهمه.", "طرف اومده یه مدل ساخته.", "به گفته رویترز اپل مدل داده.", "احترام به حریم خصوصی مهمه.",
                 "وال‌استریت ژورنال گزارش داده.", "بهترین مدل دنیا اومد."):
        assert shape.strip_opener(text) == text, text
    assert shape.strip_opener("رفقا به گفته رویترز اپل مدل داده.") == "به گفته رویترز اپل مدل داده."


def test_unreadable_replies_are_not_translations():
    for text in (
        "داداش متأسفانه محتوای این پست در دسترس نبود و چیزی از متن یا جزئیاتش باز نشد که بتونم بخونم و برات توضیح بدم.",
        "رفقا، متاسفانه متن اصلی این توییت در دسترس نیست و صفحه روی فرم ورود به توییتر (X) گیر کرده.",
        "رفیق، راستش هرچی زور زدیم این صفحه‌ای که فرستادی باز نشد و انگار سرور وسط راه جا زد.",
        # post 6595: no «متأسفانه», just «… در دسترس نیست که بشه خلاصه‌اش کرد»
        "رفیق، توی این پست فقط یه لینک از اکانت theo اومده و خود متن مطلب یا تصویری ازش اینجا در دسترس نیست که بشه "
        "خلاصه‌اش کرد. هر وقت متن اصلیش باشه، با روی باز براتون می‌خونم و خلاصه‌اش رو می‌گم.",
        # his rewrite (2026-11-28): the failure with the raw exception, his refusals, a leaked digest marker
        "نتونستم تحلیلش کنم رفیق: 429 RESOURCE_EXHAUSTED. {'error': {'code': 429, 'message': 'Resource has been exhausted'}}",
        "داش شرمنده، قاطی کردم: Deadline Exceeded",
        "این کانال جزو لیست مجاز نیست.",
        "بی‌زحمت یا متنی، یا لینکی یا عکسی بفرست تا ببینیم قضیه چیه.",
        "SKIP_DAILY_DIGEST",
    ):
        assert telegram.is_gholam_error(text), text
    for text in (
        "متاسفانه این قابلیت فعلاً در ایران در دسترس نیست و اپل گفته بعداً میاد.",  # news about availability
        "رفقا، بخش خبری انویدیا اعلام کرده بیانیه داده. البته متن دقیق بیانیه توی این پست مشخص نیست.",
        "متاسفانه متن اصلی این توییت در دسترس نیست. " + "اما ماجرا اینه که " * 60,  # long: a story follows
        "اپل گفته این مدل هنوز در دسترس نیست که بشه ازش استفاده کرد، ولی ماه بعد میاد.",  # news, not about the post
        "رفقا، مدیر انویدیا گفته نتونستم تحلیلش کنم که چرا سهام افت کرد.",  # the words, not as his opening
    ):
        assert not telegram.is_gholam_error(text), text
    post = {"id": 7, "text": "https://x.com/a/status/1", "links": [], "gholam": {"text": "داداش متأسفانه محتوای این پست در دسترس نبود."}}
    assert run.build_article(post)["body"] == []


def test_youtube_links_are_known_by_their_address():
    from pipeline import enrich
    for url in ("https://youtu.be/7GNR3Ue7QFU?is=sj1I3lQipQYqMA3g",
                "https://www.youtube.com/watch?is=sj1I3lQipQYqMA3g&v=7GNR3Ue7QFU&feature=youtu.be",
                "https://www.youtube.com/watch?v=7GNR3Ue7QFU", "https://www.youtube.com/live/7GNR3Ue7QFU?si=x"):
        assert enrich.YOUTUBE_RE.search(url).group(1) == "7GNR3Ue7QFU", url


def test_a_crawler_wall_is_not_a_title():
    # post 6543: YouTube's page said «- YouTube»; Telegram's preview has the video's title.
    links = [{"kind": "link", "url": "https://www.youtube.com/watch?v=7GNR3Ue7QFU", "title": "- YouTube"}]
    preview = {"title": "51. Beni: Camera Robot [Persian]"}
    assert shape.source_title("https://youtu.be/7GNR3Ue7QFU", links, preview) == "51. Beni: Camera Robot [Persian]"
    links = [{"kind": "link", "url": "https://www.youtube.com/live/x", "title": "Before you continue to YouTube"}]
    assert shape.source_title("", links, {"title": "Live 1: News and Graph Engineering"}) == "Live 1: News and Graph Engineering"


import json


def _ai_client(answers):
    """An httpx client whose chat endpoint answers with the given JSON objects, in order."""
    import httpx

    seen = []

    def handler(request):
        seen.append(json.loads(request.content))
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(answers.pop(0), ensure_ascii=False)}}]})

    return httpx.Client(transport=httpx.MockTransport(handler)), seen


def test_ai_input_is_gholams_text_or_a_shared_video():
    from pipeline import ai
    story = {"id": 1, "text": "https://x.com/a/status/1", "links": [{"kind": "tweet", "domain": "x.com"}],
             "gholam": {"text": "رفقا، اوپن‌ای‌آی یه مدل داده. https://openai.com"}, "article": {"source_title": "New model"}}
    text = ai.source_input(story)
    assert "منبع: x.com" in text and "عنوان اصلی: New model" in text and "openai.com" not in text
    video = {"id": 2, "text": "https://youtu.be/7GNR3Ue7QFU", "links": [{"kind": "link", "url": "https://www.youtube.com/watch?v=7GNR3Ue7QFU", "title": "- YouTube"}],
             "preview": {"url": "https://youtu.be/7GNR3Ue7QFU", "title": "51. Beni: Camera Robot [Persian]"}, "gholam": None, "article": {}}
    assert "51. Beni: Camera Robot [Persian]" in ai.source_input(video) and "مهرزاد" in ai.source_input(video)
    assert ai.source_input({"id": 3, "text": "Hello world", "digest": False, "gholam": None, "article": {}}) is None
    assert ai.source_input({**story, "digest": True}) is None
    # Worked out once: again only when the input or the prompt changes.
    assert ai.is_due(story)
    story["ai"] = {"v": ai.PROMPT_V, "src": ai.input_hash(text), "title": "…"}
    assert not ai.is_due(story)
    story["gholam"]["text"] += " و یه چیز دیگه."
    assert ai.is_due(story)


def test_ai_answers_are_checked_retried_then_left_out():
    from pipeline import ai
    post = {"id": 1, "text": "", "links": [], "gholam": {"text": "رفقا، اوپن‌ای‌آی یه مدل تازه داده به اسم GPT-7."}, "article": {}}
    good = {"title": "اوپن‌ای‌آی مدل تازه‌ی GPT-7 را معرفی کرد.", "short": "مدل GPT-7", "topics": ["اوپن‌ای‌آی", "اوپن‌ای‌آی"], "type": "ابزار و محصول"}
    chatty = {**good, "title": "رفقا، اوپن‌ای‌آی یه مدل تازه داده به اسم GPT-7"}
    client, seen = _ai_client([chatty, good])
    out = ai.work_out(client, post)
    assert out["title"] == "اوپن‌ای‌آی مدل تازه‌ی GPT-7 را معرفی کرد" and out["topics"] == ["اوپن‌ای‌آی"]
    assert out["v"] == ai.PROMPT_V and out["src"] == ai.input_hash(ai.source_input(post))
    assert [r["temperature"] for r in seen] == [0.0, 0.2]
    assert seen[0]["response_format"]["json_schema"]["schema"]["properties"]["topics"]["items"]["enum"] == ai.TOPICS
    client, _ = _ai_client([chatty, {**good, "short": ""}])
    assert ai.work_out(client, post) == {"failed": True, "model": ai.AI_MODEL, "v": ai.PROMPT_V, "src": out["src"]}


def test_videos_titles_chapters_and_links():
    from pipeline import videos
    assert videos.parse_title("51. Beni: Camera Robot [Persian]") == {"n": 51, "name": "Beni: Camera Robot", "live": False}
    assert videos.parse_title("Live 1: News and Graph Engineering") == {"n": 1, "name": "News and Graph Engineering", "live": True}
    assert videos.parse_title("Some other video")["n"] is None
    # YouTube's invisible direction marks (episode 53 was missed because of them).
    assert videos.parse_title("\u200e53. \u2067کلاد کد چطور کار می\u200cکنه\u2069 | How Claude Code Works [Persian]") == {
        "n": 53, "name": "کلاد کد چطور کار می\u200cکنه | How Claude Code Works", "live": False}
    desc = "Papers:\nhttps://arxiv.org/abs/2501.00001.\n\n00:00 Intro\n02:15 - The idea\n1:02:03 Results\nhttps://t.me/dlmehr"
    assert videos.chapters(desc) == [{"t": 0, "title": "Intro"}, {"t": 135, "title": "The idea"}, {"t": 3723, "title": "Results"}]
    assert videos.chapters("01:00 not from the start\n02:00 b\n03:00 c") == []
    assert videos.links(desc) == ["https://arxiv.org/abs/2501.00001"]


def test_videos_merge_keeps_what_a_source_lacks():
    from pipeline import videos
    old = {"videos": [{"id": "a", "title": "50. RL [Persian]", "date": "2026-11-07", "post": 6384, "description": "00:00 A\n01:00 B\n02:00 C"}]}
    merged = videos.merge(old, {"a": {"id": "a", "title": "50. RL [Persian]", "duration": 3600, "description": None},
                                "b": {"id": "b", "title": "51. Beni [Persian]", "date": "2026-11-15"}})
    assert [v["id"] for v in merged] == ["b", "a"]
    a = merged[1]
    assert a["post"] == 6384 and a["duration"] == 3600 and a["n"] == 50 and len(a["chapters"]) == 3


def test_new_post_waits_for_gholam():
    from datetime import datetime, timedelta, timezone

    ago = lambda m: (datetime.now(timezone.utc) - timedelta(minutes=m)).isoformat(timespec="seconds")
    tweet = lambda m: telegram.TgPost(id=9, date=ago(m), text="https://x.com/a/status/1", links=["https://x.com/a/status/1"])
    post = lambda **kw: {"gholam": None, "digest": False, **kw}
    assert run.awaits_gholam(tweet(1), post()), "a minute-old tweet waits for his translation"
    assert not run.awaits_gholam(tweet(run.config.GHOLAM_HOLD_MINUTES + 1), post()), "not past the hold"
    assert not run.awaits_gholam(tweet(1), post(gholam={"text": "رفقا، …"}))
    assert not run.awaits_gholam(tweet(1), post(digest=True)), "he skips the digests"
    video = telegram.TgPost(id=9, date=ago(1), text="https://youtu.be/7GNR3Ue7QFU", links=["https://youtu.be/7GNR3Ue7QFU"])
    assert not run.awaits_gholam(video, post()), "nor Mehrzad's bare video shares"
    assert not run.awaits_gholam(telegram.TgPost(id=9, date=ago(1), text="", links=[]), post()), "nothing for him to read"


def test_model_topics_must_be_named_in_the_text():
    from pipeline import ai

    text = "منبع: x.com\nمتن: رفقا، Liquid AI دو تا مدل جدید معرفی کرده که صدا رو هم می‌فهمن؛ از Claude سریع‌ترن."
    # آنتروپیک is named (Claude), انویدیا isn't: the model can't file the story under a company it never mentions.
    assert ai.grounded(["انویدیا", "صدا و موسیقی", "آنتروپیک"], text) == ["آنتروپیک"]
    assert ai.grounded(["کسب‌وکار"], "OpenAI's revenue doubled") == ["کسب‌وکار"]
    assert ai.tidy({"title": "مدل تازه", "short": "مدل", "topics": ["گوگل"], "type": "خبر"}, "Gemini 4 is out")["topics"] == ["گوگل"]


def test_extras_v2_keep_only_what_the_text_says():
    from datetime import date

    from pipeline import ai_more

    text = ("تاریخ: 2026-11-09\nمتن: مدل GPT-6.2 Astra توی بنچمارک AA-Robotics v0.1 با امتیاز ۷۹ صدرنشین شده و از GPT-6.2 Sol "
            "(با ۷۸ امتیاز) جلو زده. عرضه از همین سه‌شنبه شروع می‌شه و هفته بعد به نزدک می‌ره؛ رویداد ۲۰ نوامبر هم هست.")
    models = ai_more.tidy_models([
        {"name": "GPT-6.2 Astra", "maker": "اوپن‌ای‌آی", "scores": [{"bench": "AA-Robotics v0.1", "value": "78"}]},
        {"name": "GPT-6.2 Sol", "maker": "اوپن‌ای‌آی", "scores": [{"bench": "AA-Robotics v0.1", "value": "۷۸"}]},
        {"name": "Gemini 9", "maker": "گوگل", "scores": []},
    ], text)
    assert [m["name"] for m in models] == ["GPT-6.2 Astra", "GPT-6.2 Sol"], "a model the text never names is dropped"
    assert models[0]["scores"] == [], "78 is Sol's score, not Astra's"
    assert models[1]["scores"] == [{"bench": "AA-Robotics v0.1", "value": "78"}]
    events = ai_more.tidy_events([
        {"date": "2026-11-10", "what": "شروع عرضه‌ی سهام"},  # «سه‌شنبه»: 2026-11-09 is a Monday
        {"date": "2026-11-16", "what": "ورود به بورس نزدک"},  # «هفته بعد»: too vague to date
        {"date": "2026-11-20", "what": "رویداد سالانه"},
        {"date": "2026-11-09", "what": "همین امروز"},  # not ahead
    ], text, "2026-11-09")
    assert [e["date"] for e in events] == ["2026-11-10", "2026-11-20"]
    assert ai_more.date_said(date(2026, 11, 20), date(2026, 11, 1), "on Nov 20, 2026")
    assert ai_more.tidy_x({"importance": 3, "status": "شایعه"}, text, "2026-11-09")["status"] == "شایعه"
    assert ai_more.tidy_x({"importance": 3, "status": "maybe"}, text, "2026-11-09")["status"] is None


def test_threads_follow_one_subject_and_skip_drift():
    from datetime import datetime, timedelta

    from pipeline import related

    t0 = datetime(2026, 11, 1)
    post = lambda i, title, day: {"id": i, "date": (t0 + timedelta(days=day)).isoformat() + "+00:00", "article": {"title": title, "body": [title]}}
    # Newest first, like related.similarities: 4 → 1 are one saga (they share «مگاسپید»), 5 drifts in on looks alone.
    posts = [post(5, "گزارش مالی گوگل", 6), post(4, "هوانگ و پرونده‌ی مگاسپید در کنگره", 5), post(3, "مگاسپید و انویدیا", 3),
             post(2, "پرونده‌ی مگاسپید باز شد", 1), post(1, "شرکت مگاسپید زیر ذره‌بین", 0)]
    filler = [post(100 + i, f"خبر عادی شماره {i}", -30) for i in range(500)]  # so «مگاسپید» (4 stories) counts as rare
    ids = [p["id"] for p in posts]
    dates = [datetime.fromisoformat(p["date"]).timestamp() for p in posts]
    sim = [[1.0 if i == j else (0.9 if max(i, j) >= 1 and min(i, j) >= 1 else 0.8) for j in range(5)] for i in range(5)]
    assert related.threads(ids, dates, sim, posts + filler) == [[1, 2, 3, 4]]


def test_thread_names_and_topic_intros_are_checked():
    from pipeline import threads, topics

    assert threads.problems({"title": "ماجرای برکناری جنسن هوانگ", "summary": "هیئت‌مدیره‌ی انویدیا پس از گزارش‌ها درباره‌ی مگاسپید جنسن هوانگ را برکنار کرد و حالا از بازگشتش حرف می‌زند."}) == []
    assert threads.problems({"title": "رفقا ماجرا", "summary": "کوتاه"})
    post = {"digest": False, "ai": {"v": 2, "topics": ["گوگل"]}, "article": {"tags": ["متا"]}}
    assert topics.topics_of(post) == ["گوگل"]
    assert topics.topics_of({**post, "ai": {"v": 1, "topics": ["گوگل"]}}) == ["متا"], "v1 topics aren't used"


def test_podcast_lines_are_grounded_in_their_story():
    from pipeline import podcast
    src = "مدل Gemini 4 با امتیاز ۷۶.۴ رتبه اول شد. OpenAI هم گفت ۲ مدل تازه می‌دهد."
    assert podcast.grounded("جمنای با ۷۶.۴ اول شد", src)
    assert podcast.grounded("Gemini و OpenAI هر دو", src)
    assert not podcast.grounded("امتیازش ۸۰ بود", src)  # a number the story never says
    assert not podcast.grounded("Anthropic هم بود", src)  # a name it never says
    post = {"id": 1, "article": {"title": "تیتر", "body": ["• جمله‌ی اول خبر. جمله‌ی دوم.", "بند دوم."], "why": "چون مهمه."}, "ai": {"short": "کوتاه"}}
    lines = podcast.fallback(post)
    assert [l["who"] for l in lines] == ["p", "g", "p", "g", "p", "g"]
    assert lines[1]["text"].startswith("جمله‌ی اول")  # the bullet is gone
    assert lines[-1]["text"] == "چون مهمه."


def test_videos_retry_only_when_it_fits(monkeypatch):
    """A part's second try waits for the next run when it wouldn't finish before the step's deadline (it was killed
    with the first try's work, every run); the next run asks once more, warmer, and that one counts as the retry."""
    import time

    from pipeline import ai, videos

    calls = []
    monkeypatch.setattr(videos, "transcript", lambda vid: None)
    monkeypatch.setattr(videos, "tidy", lambda part, a, v, known: a.get("good"))

    def chat(http, system, ex, q, schema, *, name, temperature, max_tokens):
        calls.append(temperature)
        return {"good": None}

    monkeypatch.setattr(ai, "chat", chat)
    v = {"id": "x", "title": "t", "description": "d", "ai": {"v": videos.SUMMARY_V, "title": "a", "summary": "b", "todo": ["chapters"]}}
    videos.do_part(None, v, "chapters", deadline=time.monotonic() - 1)  # no time for a second try
    assert calls == [0.1] and v["retry"] == "chapters" and v["ai"]["todo"] == ["chapters"]
    videos.do_part(None, v, "chapters", deadline=time.monotonic() + 999)  # the next run: the warmer try, once
    assert calls == [0.1, 0.4] and "retry" not in v and "todo" not in v["ai"]
    calls.clear()
    videos.do_part(None, {**v, "ai": {**v["ai"], "todo": ["story"]}}, "story", deadline=None)  # no deadline: both tries
    assert calls == [0.1, 0.4]


def test_videos_cost_learned_from_the_runner():
    """The crawl's step (270 s budget, killed at 300 s) never starts a part measured to take longer."""
    from pipeline import videos

    assert videos.cost("chapters") >= 800  # seeded from the runner, not the cap-based 250 s
    took = {}
    videos.remember(took, "chapters", 846)
    assert videos.cost("chapters", took) == 846
    videos.remember(took, "chapters", 100)  # one quick answer lowers it slowly
    assert 600 < videos.cost("chapters", took) < 846
    videos.remember(took, "chapters", 900)  # a slower one counts at once
    assert videos.cost("chapters", took) == 900

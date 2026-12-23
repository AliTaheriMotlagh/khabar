# Plan: open tasks and notes

One place for everything unfinished. Last checked 2026-11-25 (data through post 6725).
Tick items off here; move anything that becomes a lasting rule into CLAUDE.md.

## Progress (2026-12-09, later): explainer films, after gitdiagram's videos

Asked: video making like https://github.com/ahmedkhaleel2004/gitdiagram (its ~1-minute explainers: a director writes
beats, a designer turns each scene into a JSON shot language — rows/columns of boxes, chips, code, numbers, arrows —
with every piece cued on a narration word; a GSAP stage with a camera draws it). Chosen: a new kind beside the news
film, not a replacement.

- [x] `pipeline/explainer.py`: Qwen directs, never narrates (Gholam's text stays the story): per paragraph a layout and
  ≤6 pieces with cue words, ≤3 moves; every piece checked on its own (`tidy`). Local Qwen 4B: ~90 s a story, scenes kept.
- [x] `src/scripts/explainer.ts`: canvas stage, row/column tree fitted to h/v/s, entrances per kind, arrows with
  packets, camera push, strike/tick/highlight, lit captions, soft hits over the film's bed. Video sheet «توضیحی».
- [x] Crawl (last step of the second pass) and backfill (14 days) run it; tests (pytest + e2e).
- [ ] Watch the first runner answers (9B): how many stories `failed`, which checks drop most (the step's log).
- [ ] Maybe: publish explainers too (R2 `<id>-<shape>-x.mp4`, a cinema filter) once they look right on real stories.

## Progress (2026-12-09): the failed-run emails, work lost between runs

- [x] **The emails** (4 failed `site` runs, 12-07 → 12-08): "Commit the model's headlines/extras" failed on «Invalid
  format 'Auto-merging data/posts/6946.json'» — `commit-data.sh`'s stdout is teed into `$GITHUB_OUTPUT`, and git's merge
  messages went there too. Now only `changed=…` reaches stdout.
- [x] **Why they conflicted, and what it cost:** the crawl and `ai-backfill` (also podcast/weekly) save the same JSON
  files; a line merge conflicted, and the loser's work was dropped (`git reset --hard`). On 12-08 the backfill redid one
  episode's cards/map three times and another's subtitle notes twice. Now a git merge driver merges `data/**/*.json` by
  key (`scripts/json-merge.py`, `.gitattributes`; lists by id/slug/term; the file's own format kept), set up in every
  workflow that commits data. Tests: `pipeline/tests/test_json_merge.py` (a real rebase that conflicted before).
- [x] **The crawl's episode step was killed in 7 runs of 12** (300 s, nothing saved, the same part again next run):
  parts' times were guessed from their token caps (chapters 250 s guessed, ~830 s taken). Now measured times
  (`videos.json took`, seeded from the runner) decide what fits, and a part's second try waits for the next run when it
  can't finish in time (`v.retry`). The crawl now leaves the long parts to the backfill.
- [x] **Podcast 12-07 lost:** `apt-get install ffmpeg` crawled for 46 min on Ubuntu's mirror until the 60-min limit.
  `scripts/ffmpeg.sh`: a static build from GitHub (checksum-checked), apt only as a fallback, each try time-limited
  (films, podcast, youtube).
- [x] `actions/upload-artifact@v5` → v7 (Node 20 deprecation warning in films.yml).
- [x] Checked, fine: no open issues, no site-health failure, pytest 87, npm test 106, astro check 0 errors, e2e passes;
  every published film (97) has its cover and length (the 11-28 item below is done).
- File budget: 10,622 files now, ~70 more a day → `publish.sh`'s 18,000 warning around March 2027.

## Progress (2026-12-06): words explained for every reader; Mehrzad's videos as lessons

Asked: more meanings of hard words for readers of every level; tools to read and understand Mehrzad's videos (he
teaches); checking sources and links; subtitles; a news video made by a free LLM on GitHub.
- [x] Glossary review by the model (`pipeline/glossary.py`): 2,756 entries, 142 names hidden on the spot; the rest ~110 s
  per three on the runner (≈ 27 h of runner time in all, most used first — the crawl does one batch per second pass, the
  backfill the bulk). Tried on the local 4B: hides «ابزار», «گزارش», «تست», «مدل»; general definitions + «مثل …».
- [x] Every reviewed term underlined in every story (was: the model's ≤4), plurals/ezafe folded, common words only on
  «بیشتر»; «واژه‌های این خبر» under the story; setting «توضیح واژه‌های سخت»; /glossary/ search and «به زبان ساده».
- [x] Episodes: the newest (54) never got a summary — the whole summary (≤3,200 tokens) never fit the crawl's 240 s and
  started over every run. Now in parts that fit, each saved. Study tools: words, prerequisites, level, quiz, flashcards,
  concept map, questions; tested end to end on the local 4B (8 parts, 6 min on a Mac).
- [x] Links: YouTube's descriptions held links shortened for display («…/how-c...»): 33 links on 18 episodes were shown
  broken. Completed from the channel's post or left out; RSS descriptions and a refetch to get them whole. Each link checked.
- [x] Subtitles: every yt-dlp call on the runner fails (its reason was never printed: now stored in `subs` and logged),
  retried weekly instead of every crawl. `--transcripts` for a Mac on a VPN; the page shows them with a search and VTT.
- [x] A news video by a free LLM on GitHub: already running — `films.yml` every 3 h (Qwen's script from the crawl, the
  site's film renderer in headless Chrome, ffmpeg → R2 → `/cinema/`, `youtube.yml` daily). Generated footage (text to
  video) needs a GPU, which free runners don't have, and it would break the rule «real material, never fabricated».
- [x] First runs watched: the episode's core summary on the runner (145 s); YouTube's bot check on the runner confirmed.
  The crawl's glossary step reviewed nothing (a batch of three, ≤178 s, never fit its 160 s): now fitted (two).
- [x] Subtitles from a Mac on a VPN (2026-12-06): 58 of 59 episodes, Persian auto-captions (current yt-dlp via `uv`;
  the venv's was too old). The summaries are now redone from them (notes, then core) by the backfill and the crawl.
  The 59th (Live 1, kvXhtwz9du8) was removed by Mehrzad: `gone`, off the site.
- [x] Shortened description links: all 18 episodes refetched whole from the Mac and their links checked.
- [ ] YouTube uploads (`youtube.yml`): skipped every day — no secrets. YT_CLIENT_ID / YT_CLIENT_SECRET are set
  (2026-12-06, also in .env.local); YT_REFRESH_TOKEN still needs the owner's Google sign-in, which Google refused from
  Iran (403 access_denied; the OAuth app must also be «In production», not Testing: tokens expire in 7 days). On a VPN:
  `node scripts/youtube.mjs auth` (reads .env.local, sets the secret with `gh`), then dispatch youtube.yml.
- [ ] New episodes: their subtitles need the Mac again (`YT_DLP=~/.local/bin/yt-dlp python -m pipeline.videos
  --transcripts` on the VPN), or cookies for the runner (`YT_DLP_ARGS`).

## Progress (2026-12-03): Search Console's index report — robots, canonicals, duplicates, thin pages

From the report of 2026-11-27 (3,922 indexed; 754 blocked by robots, 663 alternate canonical, 481 404, 1,105 discovered
and 222 crawled but not indexed, 6 duplicates). An audit of the build (every page's canonical, hreflang, links, titles):
- [x] robots.txt `Allow: /api/img/`: every picture (pages, sitemap `image:loc`) comes through the relay, and it was blocked.
- [x] og:image / JSON-LD pictures last (`posts.ts lastingPicture`: Telegram's signed URLs → the relay on the primary domain).
- [x] 24-hour summaries' titles carry their day (`pageTitle`): ~100 pages shared «خلاصه اخبار ۲۴ ساعت گذشته».
- [x] /who/ duplicates: a name that is also a topic → canonical /tag/<name>/; names written the same in Persian (mistral /
  mistral-ai, codex / codecox…) → the busiest (`who.ts whoCanonical`). English pages repeating an older one's source →
  its canonical (`en.ts enCanonical`); a shared non-model page title («… | Substack») → the post's first sentence.
- [x] English pages under 30 words of source text (a tweet copied whole, 313 of 2,007): `noindex, follow` (`enIndexed`),
  unpaired from their Persian twin (Base `twinIndexed`), out of the sitemaps.
- [x] Sitemap lists only indexable, self-canonical pages, and no list's later pages (5,418 → 4,618 URLs). No hreflang on
  a noindex/non-canonical page. `rel=nofollow` on explorer-search links (`?q=`, robots-blocked). `*.pages.dev` → noindex.
- [x] `tests/seo.test.mjs`: no internal link to an unbuilt page, hreflang reciprocal, unique story titles, sitemap pages
  indexable + self-canonical, no Telegram og:image, robots allows the relay.
- The 404s were mostly links to unbuilt /who/ pages, fixed 2026-11-26 (validation started); the build has none now.
- Open: Search Console → validate "Blocked by robots.txt" and "Duplicate…" after the deploy. Pre-existing, not SEO: 3 site
  tests (timeline day/lead, rss) fail on today's data before and after these changes.

## Progress (2026-11-28, night): films fixed — reels, publishing, subtitles, bulletins, SEO

- [x] Reels with the source's video and pictures: the video/picture in a slot at the top, headline/card/subtitles below
  (they covered it); its blurred backdrop is the video itself (was another picture; also no longer keeps every frame).
- [x] Mixed lines: «Mistral Large 4» (a number after English, at a row's end) and «OpenAI،» kept left to right.
- [x] Publishing: «انتشار برای همه» was hidden for most films (a part the story doesn't have, or the reel's ticker,
  counted as "not standard"); upload status and the server's reason shown; a kept film keeps its cover and length.
- [x] `/api/tts` had no `k=film`: every film line on the cloud voice was the headline. Fixed + tested.
- [x] Subtitles: the headline whole from the start, captions per sentence, timing matched word by word when the spoken
  and written words differ (was spread evenly).
- [x] The 24-hour summary and the week's recap as film bulletins; the runner and the cinema include the summary.
- [x] Headlines in films are the real ones, whole: the ticker and «ماجرا تا اینجا» used the circles' few-word `short`
  (fragments like «کوانتومی کردن گرانش»); the timeline wraps instead of squeezing; «ماجرای «ماجرای …»» fixed (every
  thread's name starts with «ماجرای»).
- [x] SEO: R2 `films/index.json` → the story page's player + `VideoObject` (fa and en).
- [x] `MEDIA_KEY` set (Cloudflare Pages production + GitHub, 2026-11-28). films/podcast/youtube install ffmpeg (gone from
  GitHub's runner image: the first podcast run failed on it). Podcast 2026-11-27 published.

## Progress (2026-11-28, evening): films like a newscast, a setup before making, the cinema redesigned

- [x] Films show the story's own video (`/api/clip` relay + `footage.ts`, its sound under the voice), a drawn backdrop when
  there's no picture, status/importance chips, a ticker, count-up numbers, stingers, subtitle band, a cover JPEG.
- [x] The host matches the voice: Parisa for a woman's voice (Cilla Parisa/Sila, Khadijah, Azure Dilara), Gholam otherwise.
- [x] Video sheet: setup first (shape, kind, parts, look); `/videos/` teasers no longer overwrite the reader's choice (the
  «ویدیو» icon opened the wrong kind after a teaser — e2e test added).
- [x] `/cinema/` redesigned + `/en/cinema/`; R2 keeps each film's cover and length (`?meta=1`).
- [ ] Check `/api/clip` on Cloudflare with a real X video (the dev machine can't reach video.twimg.com; tested with a mock
  clip), and a film with footage on a mid-range phone (decode + encode at once).
- [x] Films published before today have no cover/length: the cinema falls back to the story's picture; `films.yml` adds
  them for new ones. (2026-12-09: all 97 in films/index.json have both.)

## Progress (2026-11-28, later): films, cinema, podcast, YouTube — built

- [x] Story films (`film.ts`), Gholam and Parisa drawn (`anchor.ts`), written names shown as written; tested on 6768/6766/6770
  (landscape + reel, Ganji and Cilla voices: 42–55 s to make a ~2.5 min film on a Mac).
- [x] Public films: R2 + `functions/media`, «انتشار برای همه», `/cinema/` (double-buffered players, «بعدی» cards).
- [x] `films.yml` (every 3 h), `podcast.yml` (07:30 Tehran), `youtube.yml` (09:00 Tehran) — tested locally end to end
  (wrangler pages dev with local R2; a 4:21 episode, −17 LUFS; a 4:56 bulletin with chapters, dry run).
- [ ] **Yours:** `MEDIA_KEY` (same value) as a Cloudflare Pages secret and a GitHub secret — then dispatch `films` and
  `podcast` (day 2026-11-27 has a written episode waiting for its sound). YouTube: a Google Cloud OAuth "Desktop app"
  client (YouTube Data API v3 on) → `YT_CLIENT_ID`/`YT_CLIENT_SECRET` secrets → `node scripts/youtube.mjs auth` → `YT_REFRESH_TOKEN`.
- [ ] The podcast's dialogue by the model is untested on the runner's 9B (validated + falls back per story); read the
  first few episodes. Real source footage (the post's own video) inside films: not yet (stills only).
- [ ] Cilla Mini (the films' and podcast's voices) is CC BY-NC: fine while non-profit; switch voices before ads/money.

## Plan (2026-11-28): news videos like a class, Gholam as anchor, a two-host podcast — all at $0

**Goal:** a reader *understands* a story in under two minutes and enjoys it: real material from the source, every
idea shown (not just read), the same friendly voice the channel has. Measured, not guessed (see "How we know").

### Rules that don't bend
- **Real material, never fabricated footage.** What's on screen is the source's own media (its video, pictures, the
  post itself) and things we draw from facts in the text (charts, timelines, diagrams). Generated imagery only as a
  labelled illustration of an *idea* («یک مدل زبانی چطور کار می‌کند»), never of a real person or a real event.
- **Gholam is Mehrzad's persona:** his face, look and voice for the anchor need Mehrzad's OK before anything ships.
  The anchor is an *illustrated character*, not a human-looking face, and always labelled «مجری هوش مصنوعی».
- **$0:** heavy work runs on the reader's device (WebGPU/WebCodecs, as video.ts does now) or on the GitHub runner
  (public repo = free minutes, CPU only). Big files never go into Cloudflare Pages (25 MiB per file, 20,000 files).
- **No new file per story** (file budget): a story's video plan lives inside its card.json, as `video` does today.
- **Licences:** only voices/models allowed commercially once ads are on (not Cilla Mini, CC BY-NC); source clips
  short, credited, linked — commentary on the news, not re-uploads of whole videos.

### Where things run and live (all free tiers)
| What | Made where | Hosted where |
|---|---|---|
| A story's video | reader's device, on tap (as now) | not hosted: shared from the device |
| Daily / weekly video | runner: headless Chrome runs the same renderer | Cloudflare R2 (10 GB, free egress) on a subdomain (`media.`) + YouTube + the Telegram channel; Aparat for readers in Iran if its upload works |
| Podcast MP3s | runner: sherpa-onnx voices (or Azure's free 500K chars/month for neural voices), ffmpeg mix | R2 + `podcast.xml` on the site → Apple/Spotify/Castbox/YouTube Podcasts |
| Scene plans, dialogue scripts | runner: Qwen (as ai_more.py) | card.json / data/daily, data/weekly |
| Anchor animation | reader's device or runner (same code) | inside the videos |

R2 sizes: podcast ~3 MB/day (64 kbps mono), daily video ~15 MB, weekly ~40 MB → ~8 GB/year: prune videos after
90 days (YouTube keeps them), keep MP3s. Reachability from Iran: R2 on our own domain (as Cloudflare Pages is), never
`r2.dev`; YouTube/Telegram are filtered there, so the site's own player is the main one.

### 1. The storyboard (runner, Qwen) — the base of everything
`ai_more.py` v3 adds `ai.x.board`: 6–9 scenes per story, each `{type, say, show}`, chosen from fixed scene types (the
model picks and fills, it never invents visuals). Every number/name in `say` must be in Gholam's text or the source
(the `score_said`/`date_said` checks, reused); a failing scene is dropped, not repaired. Scene types, a class's order:
1. **hook** — the source's own video's first seconds, or its best picture, + the headline (≤5 s, no intro).
2. **source** — the post itself, drawn as a card from the data we already have (avatar, handle, date, text, its
   picture), the Persian line under it: «این را @handle نوشته».
3. **footage** — the source's video clip (muted under the voice, or with its own sound for a quote), «منبع: …».
4. **explain** — «به زبان ساده» (`ai.x.simple`) with a drawn template: compare bars, before/after, steps with
   arrows, a timeline; a hard word gets a glossary card (`data/glossary.json`).
5. **numbers** — benchmark/price/date charts from `ai.x.models`, `events` (already checked against the text).
6. **context** — the maker's card (entities.json) and «ماجرا تا اینجا»: the thread's earlier stories as a timeline.
7. **why** — Gholam's closing take (his words, not the model's, when he wrote one).
8. **quiz** — `ai.x.quiz`: the question, a 3-second pause with a countdown, the answer. The class feeling.
9. **outro** — the link, «دنبال کن».
Burned-in captions with the word lit (as now), a «آرام‌تر» speed for learners, and the same plan read by «گوش دادن».

### 2. The renderer (refactor of src/scripts/video.ts, 1,310 lines)
- Split into `src/lib/scenes/*.ts` (pure canvas drawing per scene type, no DOM) + `render.ts` (timeline, WebCodecs,
  mediabunny). Same code on a phone, a laptop and the runner's headless Chrome — one look everywhere.
- Real clips: decode the source's MP4 through the site's relay with WebCodecs `VideoDecoder` (mediabunny reads it),
  frames drawn into the scene. **Check first:** relaying video through Pages Functions (10 ms CPU per request on the
  free plan; streaming should pass, measure it) and that X's video CDN answers the relay.
- Look: Ken Burns on stills, picture cut-outs with soft shadows (background removal on WebGPU via transformers.js,
  only where `navigator.gpu` exists; plain frame elsewhere), cross-fades, a music bed synthesized with WebAudio
  (no licence to clear), loudness evened out.
- Shapes as now: 16:9, 9:16 reel (safe zones), 1:1.

### 3. Gholam, the anchor
- **Tier 1, every device (ship this):** an illustrated 2D Gholam rig — layers for head, eyes (blink), brows, ~10
  mouth shapes, two or three hand gestures — drawn on the same canvas. Lips from the sound: `align.ts` already times
  each word; letters → mouth shapes spread over the word, the jaw from the loudness. Cheap, sharp at any size, the
  same on a phone. He opens, does «چرا مهمه؟» and the quiz full-frame, sits in a corner (PiP) during footage.
- **Tier 2, WebGPU experiment:** a neural talking head from one portrait of the illustrated Gholam (LivePortrait
  ONNX on onnxruntime-web WebGPU), pinned + SHA-256-checked like the voices. Ship only if it runs ≥ real time on a
  mid-range laptop and the model is ≤ 300 MB; else Tier 1 stays. Phones stay on Tier 1.
- His voice: one male Persian voice, the same in videos and podcast, allowed commercially; his colloquial register
  comes from his own text, so it already sounds like him.

### 4. Daily and weekly
- **«خبر امروز» (daily, ~3 min):** Gholam opens, each story a short block (hook → footage/source → one explain or
  number → why), a closing recap and a quiz. Chapters = stories (YouTube chapters too). Made at a fixed Tehran hour by
  a new `media.yml`, rendered on the runner, uploaded to R2/YouTube/Telegram; `/today/` and the home card play it.
- **«کلاس هفته» (weekly, 8–10 min):** the top 5 stories in depth, *one concept of the week* taught properly (a
  glossary term, with drawn diagrams), the week's numbers, a 5-question quiz, «هفته‌ی بعد منتظر چه باشیم» from
  `events`. From the existing weekly recap (`daily.py --weekly`).

### 5. The two-host podcast «پادکست خبر» (daily ~6–8 min, weekly ~15)
- **Hosts:** Gholam (explains, his tone) and a second host (asks what a beginner would ask; a woman's voice) — the
  class dynamic in audio. Script = dialogue JSON `[{who, text, story}]` by Qwen from the day's stories, grown from
  `daily.py`'s host lines; every number checked against the source as above; a line that fails is cut.
- **Sound:** runner, sherpa-onnx in Node (`scripts/voices.mjs` already runs the voices there) or Azure neural voices
  within the free 500K chars/month (the daily show ≈ 135K/month — check /admin/'s current use first); ffmpeg: a
  short jingle (ours), −16 LUFS, MP3 64 kbps mono with chapter marks.
- **Out:** R2 + `podcast.xml` (iTunes tags) → Apple Podcasts, Spotify, Castbox (big in Iran), YouTube Podcasts (with
  the daily video as its picture track). On the site: one more queue of listen.ts with the transcript lit word by
  word, chapters = stories, offline in `audio-v1` (as /saved/).
- **No download needed on the site:** a reader who has an on-device voice can play the same script live (as
  playlist.ts does), so the site works even if R2 is unreachable.

### Order of work (each step ships on its own)
1. [ ] **Prereqs (yours):** Mehrzad's OK for the anchor and the content's use; an R2 bucket + `media.` subdomain;
   a YouTube channel + OAuth refresh token as a secret; which voices are licensed for an ad-supported site.
2. [ ] Storyboard v3 + validators + golden-set check (`--eval`), then the scene types source/footage/numbers/quiz.
3. [ ] Renderer split (`lib/scenes/`), headless render on the runner proven with one daily video.
4. [ ] Podcast: script → audio → R2 → `podcast.xml` → the site's player. (Audience + sponsor slot.)
5. [ ] Anchor Tier 1 in every video. 6. [ ] Weekly class. 7. [ ] Tier 2 WebGPU experiment.

### How we know it's better
Count with the presence beat (no new requests): a video played to its end, quiz answered and right, shared; podcast
plays and finishes (from R2 logs and the site player). Bars: ≥50% finish the daily video, ≥60% answer its quiz
right, a story video made on a mid phone in ≤ its own length, files ≤ 25 MB. Five readers watch three videos each and
explain the story back: that's the real test.

## Progress (2026-11-28): Gholam's rewrite, an English on-device voice

- [x] Gholam's code was rewritten (github.com/mehrzads/gholam, 2026-11-28: threads, quoted posts, up to 4 tweet photos,
  Jina Reader for articles, Gemini `gemini-4-hydrogen`). Effects here: no «چرا مهمه؟» any more (the model's `whyByModel`
  fills it, already live since ~11-25), «•» lists (handled by `shape.BULLET_RE`), and failures now posted as Persian
  replies with the raw exception («نتونستم تحلیلش کنم رفیق: …») — unsigned, from his account, so they would have been
  published as the story: now in `telegram.GHOLAM_ERROR_RE` (tests). None had reached `data/` yet.
- [x] English «Listen» with a natural voice on the device: Kitten TTS nano v0.2 (Apache-2.0, 42 MB, 8 speakers), picked
  in the English settings sheet; the device voice stays the default; one tip toast on the first listen. Measured: rtf
  0.43–0.55 on one M-series core (≈ real time on a phone; read-ahead of one sentence keeps it gap-free on a Mac: first
  words 2.6 s after the tap, ~100 ms between sentences); Whisper heard 5 of 8 speakers with only the «Hi!» missing.
  [ ] Check on a real mid-range Android phone: if it stutters, read ahead two sentences or show «slow on this phone».
- [ ] License, before earning money from the site: Cilla Mini (3 Persian voices) is CC BY-NC 4.0 — non-commercial only.
  With ads on, drop it from VOICES or ask its author (mehdi-hf) for permission. Kitten, Piper, Matcha voices are fine.

## Progress (2026-11-25): updates, English edition, explorer, ads, speed

### Why the site stopped updating (fixed in code; one step is yours)
- **The 1-minute cron called a dead address.** README told cron-job.org to call `khabar-ai.vercel.app/api/watch/`; that
  Vercel deployment now answers `402 DEPLOYMENT_DISABLED`. Posts 6716–6724 (16:03→19:50 UTC on 11-24) started no crawl;
  the next was GitHub's schedule at 20:22. **Yours:** in cron-job.org change the URL to
  `https://blog.remixt.app/api/watch/?key=<WATCH_SECRET>` (Cloudflare already has `WATCH_SECRET` and the token: it
  answers 401 without the key).
- **2026-11-25 (later): the cron is now ours.** `workers/watch/` is a Cloudflare Worker with a 1-minute cron trigger
  (Workers Free) that calls `/api/watch/` without the key (the shared tick, 50 s) — no secret, no cron-job.org.
  **Yours, once:** `npx wrangler@4 deploy -c workers/watch/wrangler.toml` (then cron-job.org can be deleted).
  Also fixed in `server/watch.js`: a post older than the 60-min window but newer than the last crawl was ignored
  (6734–6735 at 05:07 UTC waited for a dispatch at 07:18) — now any such post starts a crawl once past the grace;
  a failed crawl no longer blocks until GitHub's schedule — it is retried after 20 min (`WATCH_RETRY`).
- **Backup without the cron:** open pages now tick `/api/watch/` (no key) every 3 min while visible; one answer a minute
  is shared through Cloudflare's cache, so the channel/GitHub are asked ≤1×/min per data centre.
- **Publishing waited for the model.** A crawl ran ~10–17 min of AI before its commit and deploy. Now: crawl → commit →
  build → Cloudflare deploy (minutes) → AI headlines (fa + en) → deploy → notify → AI extras → deploy → Pages mirror.
  `scripts/commit-data.sh`, `scripts/publish.sh`. The separate `cloudflare`, `notify` and Vercel `prune` jobs are gone.
- **Cloudflare didn't cache the API.** Vercel's CDN honoured `s-maxage`; Pages Functions don't. Every cloud-voice clip
  was re-synthesized by Azure on every listen and every picture re-fetched. `functions/_router.js` now keeps `s-maxage`
  answers in Cloudflare's cache (ranges served from it).

### Cloudflare stays $0
- Pages Free never bills: past a limit it refuses. Limits that matter: **20,000 files per deployment** (now 9,500 —
  `publish.sh` warns at 18,000), 100,000 Function requests/day (`public/_routes.json` limits Functions to `/api/*`,
  `/rss/top.xml`, `/ads.txt`; static pages never count). **Yours:** don't add a payment method / Workers Paid.
- **R2 is the exception: it bills past its free tier** (enabling it needs a payment method): 10 GB-month storage, 1M
  writes (Class A) and 10M reads (Class B) a month. Measured 2026-12-09: 218 films, ~17 MB each, ~20 a day (~340 MB/day),
  nothing deleted — 10 GB by the end of December. Now `POST /media/prune` (owner key; films.yml after every run) deletes
  the oldest films until the bucket is under 8 GB (≈ 3 weeks of films; podcasts stay) and rebuilds `films/index.json`
  from the listing. `/media/films/?ids=` reads that index (edge-cached) instead of up to 360 HEADs a call.
  [ ] Check R2 usage once a month (dashboard → R2 → khabar-media → Metrics). To keep films longer: a lower film bitrate.
- File budget: each story = page + card.json + Pagefind fragment (fa) + English page ≈ 4 files → ~80 a day → ~130 days
  of room. [ ] Before ~18,000: bundle old card.json files or drop old Pagefind fragments.

### Done
- [x] Timeline filter bar: wraps on desktop (mouse) instead of a sideways strip that widened the page.
- [x] «تأییدنشده» on official news: `src/lib/source.ts sourceKind/settleStatus` — the maker's own account or site is
  «رسمی» (e.g. @Tesla 6680, @neuralink 6670), a newsroom's at least «گزارش» (@Reuters 6669, @business 6631), a lede
  naming «حساب رسمی» too; tests in `tests/source.test.mjs`.
- [x] Speed: off-screen timeline cards skip layout/paint (`content-visibility`), no blur on phones' sticky bars, navigation
  preload in `sw.js`, hover/touch prefetch for Safari/Firefox (Chrome already had speculation rules).
- [x] **English edition** `/en/` (home, pages, story pages, topics, videos, about, explorer, archive, RSS `en/rss.xml`):
  the real source text (tweet, linked article, quote), never Gholam's; hreflang pairs (page + sitemap), og:locale,
  NewsArticle `inLanguage: en` with `workTranslation`, English settings sheet, device English voice for «Listen»,
  header switch remembered (the Persian home opens the English one for a reader who chose it; crawlers always get fa).
  `src/lib/en.ts`. 1,895 of 2,086 stories have English source text; the rest are Persian-only posts.
- [x] English headlines by the model: `pipeline/ai_en.py` (`ai.en`, one short call, ≤80 tokens out) in every crawl and in
  `ai-backfill.yml`; the site falls back to the article's own title or the source's first sentence.
- [x] **Explorer** `/investigate/` + `/en/investigate/`: any company/person/model/topic/words → stories per week (and vs a
  second subject), how it was reported, rumour → official inside one running story, named together, publishers, the
  whole story oldest first. **Archive** `/archive/` + `/en/archive/`: a calendar (Jalali / Gregorian) shaded by news,
  any day's stories, «همین روز در ماه‌های قبل». One file, `/investigate.json` (~680 KB, ~150 KB compressed).
- [x] **Ads**: `server/ads.js` + `/admin/` «تبلیغات» (house banner / any network's snippet in a sandboxed frame / AdSense;
  slots home, story, sidebar, video; per language; `/ads.txt`); views/clicks counted with the presence beat.
  Vercel Hobby forbade ads; Cloudflare's free plan doesn't.
- [x] Banner: `Masthead.astro` on both homes (aurora, live line, today/week/sources/readers, ways in, newest headline);
  a new turning logo mark; a brand-coloured hairline under the header.
- [x] Mehrzad's videos: summaries v2 (`SUMMARY_V` 2 — whole-episode write-up, 8–12 points, chapter descriptions,
  quotes, names → explorer, takeaways, a teaser script used by the teaser video), chapter map bar on episode pages.
  The backfill redoes all 57. **Known gap:** all 57 were summarized from the description only — the runner never got
  subtitles (YouTube refuses it). [ ] Yours, if wanted: upload/allow captions another way (e.g. the channel's own
  YouTube Data API OAuth) — not worked around in code.
- [x] Voices: «-ation» → «یشن», a voiced plural s → «ز» (teams, kings…); the lexicon (model's spellings) still wins.
- [x] Fixed `tests/lines.test.mjs` (compared a page without the lexicon against card.json with it).

### Still open
- [ ] Persian homographs / ezafe for the on-device voices (needs a Persian G2P or diacritics in the lexicon; listen to
  20 stories per voice first and list the words that go wrong).
- [ ] After the backfill: check `/en/` headlines by eye (20 stories) and `/videos/` v2 summaries.
- [x] README's deploy section is Cloudflare's now (secrets, limits, the watch Worker); Vercel is only named as disabled.

## Progress (2026-11-18)

- **Fixed: 10 failed runs in a row** (2026-11-17 18:56 → 11-18 01:16): post 6595 linked X's login wall, whose generic
  picture (abs.twimg.com) reached the RSS feed and failed `tests/site.test.mjs`, so Pages and notifications stopped for
  ~9 h (Vercel kept serving). Fixed at the source (enrich skips X login walls; `feedPicture` never emits an unrelayable
  filtered-CDN address; `PLACEHOLDER`/`WALL_TITLE`), and `notify` no longer depends on the Pages tests.
- [x] P0-1 (6543 listed: YouTube-only posts get a Persian headline/line; oEmbed for YouTube links)
- [x] P0-2 (checkout `ref: main`; rebase aborted between tries; a conflict is a warning, a push failure still fails)
- [ ] P0-3 **yours**: regenerate the token. Code follow-up done: /admin/ shows the token's expiry (GitHub header), failing runs.
- [x] P0-4 (all actions on Node 24: checkout v7, setup-python v7, setup-node v7, configure-pages v6, upload-pages-artifact v5, deploy-pages v5)
- [x] P1-B: Qwen3.5-9B on the runner in every crawl (headline, short, type); golden set 39 posts; `ai-eval.yml`,
  `ai-backfill.yml` (first 400-post run dispatched 2026-11-18 ~03:50 UTC; ~1,400 left after it → dispatch again).
  Bake-off: 9B 38/39 headlines pass, type 30/39, ~21–30 s/post; 4B ~27 s/post and flipped a meaning (6605), cancelled
  at 28/39. **AI topics not used** (precision 49% vs rules 72%). Type filter chips on the home timeline; short lines in
  multi-story pushes; /admin/ AI coverage (`/ai.json`).
  Open (optional, the site doesn't use `ai.topics`): improve topics (prompt without few-shot bias toward آنتروپیک, «only
  if named in the text»), re-eval, then maybe `ai.topics` where the rules found none — a prompt change bumps `PROMPT_V`
  and redoes every headline, so not while the backfill runs. `ai.short`: done where space is short (the /today/ end
  screen's recap tiles, notifications, /week/, /glossary/; the rail is one circle now, the peek has room for the
  headline). Open question 3 (headline everywhere): done as yes.
- [x] P1-A: `data/videos.json` (56 videos, ep. 1–51 + lives, via yt-dlp on the runner), `/videos/`, episode pages,
  home card 48 h, red rail circle 7 days, `rss/videos.xml`, push kind `video` in every mode, header/footer links.
  Open: category shelves (needs a video AI call: title + description → category, Persian summary for ep. 1–41);
  a new episode found by yt-dlp before Telegram is listed on /videos/ but not on the home card (newVideo uses dates only — fine).
- [~] P1-D: story page (gliding pill, muted rest via `::highlight`, tap a word), listen bar caption, setting.
  Open: /today/ player captions, brief items lit inline, labeled timing fixtures + median/p90 test, Playwright test in CI.
- [x] P1-C (done below, 2026-11-18 evening: vertical/short video, share caption, «۶۰ ثانیه خبر امروز», episode teasers, made/shared counters)
- [x] P2 (all twelve items: done below, 2026-11-18 evening)

## Progress (2026-11-18, evening): P1-C, P1-D, P2, SEO, admin — code done, not committed yet

- [x] **SEO**: sitemap with `lastmod` + story pictures; `CollectionPage`/`ItemList`/`BreadcrumbList` on lists, topics, videos,
  /who/; `speakable`, `wordCount`, `mentions` on stories; video `Clip` chapters; descriptions ≤158 chars (social cards keep
  300); `rel=prev/next`; `/llms.txt`; robots skips JSON files; **IndexNow** (Bing/Yandex…) from `scripts/notify.mjs`, key
  `public/a2e8b0f2….txt` = `SITE.indexNowKey`; Google's verification file `public/google9dca6b8d6eae63d6.html`; optional
  `PUBLIC_GOOGLE_SITE_VERIFICATION` / `PUBLIC_BING_SITE_VERIFICATION` env meta tags. `tests/seo.test.mjs`.
- [x] **Admin**: readers 30 days, top today/week, usage events (`ev:<day>`, sent with the presence beat: no extra requests),
  Azure TTS characters vs the free 500K with month-end pace, push by mode, comments/reactions, the build's content report
  (`/ai.json`: posts per day, hidden posts and why, AI coverage per field), automatic comment flags.
- [x] **P2-1** translation fallback (`ai_more.py` story, «ترجمه‌ی خودکار») · **P2-2** spoken names (`data/lexicon.json`,
  acronyms/numbers spelled in code, `server/_say.js` shared by the cloud voice and the browser, word highlight mapped back)
  · **P2-3** video summaries from subtitles + shelves · **P2-4** related + same-news clusters (`pipeline/related.py`,
  Qwen3-Embedding-0.6B, `data/related.json` seeded locally for 1,825 stories; CLUSTER_SIM 0.86 tuned by eye) · **P2-5**
  glossary (/glossary/, tap a term) · **P2-6** /who/ pages · **P2-7** podcast host lines · **P2-8** importance (hero,
  «مهم»، «مهم‌ترین اول» order) · **P2-9** «به زبان ساده» · **P2-10** quiz + «کنجکاو» badge · **P2-11** weekly recap
  (`weekly.yml`, push kind `weekly`) · **P2-12** comment checks (needs `KV_REST_API_URL`/`KV_REST_API_TOKEN` as GitHub secrets).
- [x] **P1-C** vertical/landscape/square, short ≤60 s from `ai.x.video`, no long intro, source credit, share caption + copy,
  made videos kept in Cache Storage `video-v1`, «۶۰ ثانیه خبر امروز», episode teasers, made/shared counters.
- [x] **P1-D** /today/ captions, brief words lit, median/p90 regression test (made-up clips).
- [x] ~~dispatch `ai-backfill`~~: the 2026-11-18 21:12 run died on a model timeout (before `chat`'s 2× retry and
  `server_gone`); re-dispatched 2026-11-19 00:08 UTC (run 44426528494, chains itself). 242/2,120 headlines, 17 extras done then.
- [x] ~~`ai_more` quality by eye~~ (2026-11-19, the 17 posts that had `ai.x`, 6612–6630): fluent Persian, sensible
  importance, quiz and share lines; one slip — 6625's «به زبان ساده» calls Alexandr Wang «طراح معروف» (invented role).
  Look again at ~20 older posts once the backfill has done a few hundred.
- [x] ~~build time~~: 18 s locally with the formatter cache (2026-11-19) — nothing more to do.
- [ ] Real hand-labeled timing clips (P1-D, needs a person). ~~Playwright tests~~, ~~follow on /who/~~ (done).

## Progress (2026-11-18, night)

- [x] **Video maker, the wait**: the sheet plays a silent preview of the video itself (text paced) while the voice is
  made, then shows the real frames as they're encoded; four steps, a ring, time left. «ادامه در پس‌زمینه» / ✕ / Escape /
  a tap beside it keep it going in a floating frame (`[data-vs-pill]`, its live frame in a progress ring); a toast and
  the frame say when it's ready. Only «لغو» stops it. One video at a time.
- [x] **Video maker, the look**: the picture on screen blurred behind everything (every shape), the panel's shadow,
  pictures far from the panel's shape shown whole over their blur (charts, slides) instead of cropped, black letterbox
  bars trimmed (YouTube thumbnails), the said word pops, text auto-sized (up to 1.7×) to fill its room, short headlines
  larger, a headline with no picture centered. Vertical = reel: story-like progress at the top, text inside Instagram's
  safe zone, names and source in the lower band. Bitrate 2.2/1.9/1.4 Mbps (v/s/h), capped at ~25 MB for long videos
  (a 45-s reel ≈ 12 MB, the 5-min full summary ≈ 25 MB).
- [x] **Teasers for every YouTube video**: episodes without a summary get one from what's known (number, length,
  chapters, title); a «تیزر» button on every card of /videos/ and the hero, «خلاصه» → `#summary` when there is one.
- [x] **Notification pictures**: `recent.json` `image` (the relay on the primary domain, never a filtered CDN) →
  `scripts/notify.mjs` → `/api/push` (https only) → `sw.js` `image` (Android/Windows); monochrome `badge-96.png`.
- [x] **Follow on /who/ pages**: follows hold `who:<slug>` beside topics; story cards and `recent.json` carry them, so
  the home's «موضوع‌های من» and topic-mode notifications follow people and companies too.
- [x] **Cilla Mini voices** (https://huggingface.co/mehdi-hf/cilla-mini, CC BY-NC 4.0, credited in the voice sheet):
  three speakers (پریسا, سیلا ۱, سیلا ۲) sharing one 112 MB model, from the model's public demo Space
  (`spaces/mehdi-hf/cilla-mini-demo`, pinned commit, same SHA-256 as the gated repo's file; hf-mirror.com as fallback),
  downloaded by the existing worker (parts, resume, checked). Runs on `phonon-tts` 0.7.1 (npm, MIT/Apache, pinned,
  bundled: its worker + WASM are served by the site) — `src/scripts/cilla.ts`, with the model's own Persian front end
  (`src/vendor/cilla/`). One CPU thread (cross-origin isolation would block other hosts' pictures). No HF token needed.
- [x] **English words in Persian letters** for the browser's voices (`server/_latin.js` via `sayLine(…, latin)`): the
  lexicon first, then ~250 known names, acronyms by letters, versions/domains/dollars, spelling rules; one word → one
  word (highlight intact); the cloud voice still reads English itself and its clip addresses don't change (`cloudOf`).
  Open: once the runner writes `data/lexicon.json`, compare its spellings with these rules on 50 names.

## Progress (2026-11-19): UI/UX pass

- [x] **Reactions**: the count vanished after a reload (engage is CDN-cached ~2 min) and quick taps could reach the
  server out of order. Now one request at a time per button, undone with a toast on failure, own counts kept 3 min.
- [x] **Covers**: ~250 stories used the tweet author's 200-px avatar (X/FxTwitter link previews) as their picture —
  stretched on the page, in social cards and in notifications; arXiv's logo on 16 more. Dropped (`posts.ts`).
- [x] **Notifications**: the story's picture is also the `icon` (seen while collapsed on Android/desktop). iOS Web Push
  shows neither picture — a platform limit.
- [x] **Sources**: publisher names, language label, translate link, cited article, clean short links (`src/lib/source.ts`).
- [x] **Listen setting**: whole text / headline / headline + first paragraph / headline + last part.
- [x] **Home filter bar**: type and topic chips in one labelled row; **/me/** in tabs, history paged, earned badges first.
- [x] **/who/ data**: 14 Persian spellings fixed by hand, GPU/disease/concept hidden; accent-safe slugs in the pipeline.
- [ ] Re-check entity spellings after the backfill adds more (the 9B model misspells rare names); consider a
  hand-kept override list if it keeps happening.

## Progress (2026-11-19, night): P3 — more from the model, all free

Decided: **no Sonnet.** GitHub Models (the free route people mean by "LLM on GitHub") was retired on 2026-07-30; the
Anthropic API is paid; Claude Code's GitHub Action would spend the owner's own subscription. Qwen on the runner stays.

- [x] **P3-1 Threads** («پیگیری ماجرا»): `related.py` finds them (47 threads / 203 stories on the archive, e.g. Jensen
  Huang's fall 9, Anthropic's IPO, Qwen4, Fable 5.2, Kimi K3.1); `pipeline/threads.py` names them; story page timeline,
  home «پرونده‌های داغ», the newest story's card links to its thread.
- [x] **P3-2 Model tracker** `/models/`: models and benchmark scores from the stories, each checked against the text;
  maker by family name; maker filter chips; facts card on the story page.
- [x] **P3-3 Status + number check**: رسمی / به گزارش رسانه‌ها / تأییدنشده on stories (rumours on cards too); Gholam's
  numbers the source doesn't have, listed on /admin/.
- [x] **P3-4 Topic intros**: weekly «این روزها» on topic pages (`weekly.yml`).
- [x] **P3-5 Calendar** `/calendar/` + subscribable `/calendar.ics` (listed on /feeds/).
- [x] **Uniform stories**: every story has a «چرا مهمه؟» — Gholam's, else the model's one line, labelled.
- Not done, on purpose: search by meaning in the browser (a 25–30 MB model download fails too often for readers in
  Iran — Pagefind stays); a personal brief (the home's «موضوع‌های من» already is one); Instagram carousels (later, on
  the video maker's renderer).
- [ ] After the push: `ai-backfill` redoes extras for v2 (status/models/events) with the headlines; check `/models/` and
  `/calendar/` by eye once ~200 posts have them; run `ai-eval` for the topics.

## Progress (2026-11-19, later): Gholam's text always, the model for everything around it

The rule: **the story is always Gholam's translation** (his greeting dropped); the model writes what the site needs around
it, and translates only when Gholam never commented (`ai.story`, «ترجمه‌ی خودکار», replaced as soon as he does).

| Part of the site | Comes from |
|---|---|
| Story text, «چرا مهمه؟» / «حرف آخر» | Gholam (`gholam.text` → `shape.split_gholam`); `ai.story` only without him |
| Headline, short line, type | model (`ai.title`/`short`/`type`); Gholam's first sentence until the backfill reaches the post |
| Topics / sections | model since `PROMPT_V` 2, grounded (`ai.grounded`); keyword rules when it names none |
| English names for the voices | model (`ai.speech` → `data/lexicon.json`), then `server/_latin.js` rules |
| Related / same news | embeddings (`pipeline/related.py`) |
| Mehrzad's video summaries, glossary, /who/, quiz, simple, importance, daily/weekly | model (`ai_more`, `videos.py --summarize`, `daily.py`) |

- [x] **Topics from the model** (2026-11-19): prompt v2 defines each topic and limits «کسب‌وکار» to money news; answers keep
  only topics the text names. Replayed on the last eval's answers: precision 49% → 83% (76% with the rules' fallback),
  recall 79%, section 29/39 (rules 25/39). The bump redoes every headline (the backfill does it).
- [x] **Hold for Gholam** (2026-11-19): a new post without his comment stays off the site 10 min
  (`GHOLAM_HOLD_MINUTES`), so a crawl that runs in his ~16 s never publishes (and pushes) the English source; `watch`
  starts one more crawl when the hold ends. Gholam's reply is split at 3,900 characters by his bot; his longest so far is
  1,455, so only the first comment is read.
- [x] ~~run `ai-eval` for v2~~ (2026-11-19 01:39 UTC, on the runner): topics precision 77% (rules 72%), section 29/39
  (rules 25/39) → the model's topics stay. Headline rules 36/39, type 29/39 (v1: 38/39, 30/39), 30 s/post.

## Progress (2026-11-19, morning): the backfill got stuck

- Run 44426528494 did 100 headlines (47 min), then ran `ai_more` for 100 posts (~2 min each: ~4 h) with Python's
  output buffered (an empty log), was killed at 340 min before its commit: nothing kept, no chain. Data then: 38/2,124
  posts with v2 headlines, 214 v1 (redone for v2), 19 with extras.
- [x] Fixed `ai-backfill.yml`: `PYTHONUNBUFFERED`, **headlines for every post first**, then extras; each step gets ≤50 min
  (`AI_BUDGET`/`AI_MORE_BUDGET` from the deadline) and a hard `timeout`, then commits («data: AI backfill, …»); Vercel's
  `ignoreCommand` skips those commits (the next crawl commit deploys them: ≤100 deploys a day on Hobby). Re-dispatched.
  Expected: headlines ≈ 16 h of runner time (~4 chained runs), extras ≈ 60–70 h more.

## Progress (2026-11-18, late): production hardening

- [x] **Why the 18:27 run failed**: the /videos/ order test read every link on the page; once the runner summarized 7
  episodes their category shelves came first. The test now checks the hero + the full grids, and each shelf newest
  first. Story 6621 (a bare tweet, Gholam's comment empty) had `wordCount: 0`: a story without text counts its headline.
- [x] **Workflow**: three tries for the crawl / pip / npm; data runs with failing site tests stay green, hold the
  mirror back and keep one `site-health` issue (closes itself); code pushes also run the browser smoke test (`e2e`).
- [x] **One-time sync of every post**: `ai-backfill.yml` stops starting chunks at 290 min and dispatches its next run
  until nothing is pending (1,606 headlines, 3,071 extras, 49 episode summaries left on 2026-11-18); a run with no
  progress stops the chain. **To do: dispatch it once after this is pushed** (Actions → ai-backfill → Run workflow).
- [x] Playwright video test + UI test in CI (`tests/e2e/smoke.mjs`, 23 checks).

## Status snapshot (2026-11-17)

- The live site matches `data/`: `build.json` says latest 6580, and every crawled post since 6525 is on the site, except the 4 below.
- Crawled but not shown:
  - 6540, 6553, 6579: English 24-hour digests, hidden on purpose.
  - **6543: Mehrzad's own video «51. Beni: Camera Robot [Persian]»** (https://youtu.be/7GNR3Ue7QFU), hidden because Gholam never commented on it. → P0-1
- Ids missing from `data/` since 6300: 6352, 6491, 6492, 6516, 6534. These are probably posts deleted on the channel or service messages. I couldn't confirm because t.me is filtered from the dev machine; check them in Telegram.
- Workflow: 1 failure in the last 40 runs (2026-11-16, run 43918500283 → see P0-2). The rest succeeded.
- **Scheduled crawls are not every 20 min.** GitHub actually fired them every 3–5 h over the last two days. Fresh posts depend almost entirely on `/api/watch` → `GITHUB_DISPATCH_TOKEN` (→ P0-3).
- The repo is **public**, so Actions minutes are unlimited on the standard runner (4 vCPU, 16 GB RAM, ~14 GB disk). Actions cache: 10 GB limit, 115 MB used. This is what makes P1-B (Qwen on the runner) free.

---

## Free plans only: guard rails (every item in this plan must stay at $0)

**Rule:** no billing account, no card-backed tier, and no "pay as you go" switch anywhere. If a feature only works by paying, it's dropped or gets a free fallback. Check the limits below again when setting a feature up (checked 2026-11-17).

| Service (plan) | Free limit | Use today | What this plan adds | Guard |
|---|---|---|---|---|
| **GitHub Actions** (public repo) | standard runners free, unlimited minutes | ~17 crawls/day with commits, ~1 min each | Qwen: ~30 min/day at most; backfill a few hours once | **Keep the repo public** (private = 2,000 min/month, Qwen would use them up). Only `ubuntu-latest`, **never "larger runners"** (paid). |
| **GitHub Actions cache** | 10 GB/repo; entries unused for 7 days are evicted | 115 MB | one Qwen model (4B ≈ 2.5 GB **or** 8B ≈ 5 GB) + embedding model ≈ 0.6 GB + llama.cpp | **Never raise the repo's cache size limit** (storage past 10 GB is billed). Cache only the chosen model; bake-off candidates are downloaded uncached in a manual run. |
| **GitHub repo / Pages** | Pages site ≤ 1 GB, ~100 GB/month bandwidth (soft) | `dist` 223 MB, repo 389 MB | small JSON files (`lexicon`, `glossary`, `entities`, `daily`, `weekly`, `videos.json`) | Video subtitles and embedding vectors are **not** committed (cache/temporary). Watch `dist` size as new page types arrive. |
| **Vercel Hobby** | 100 build h/month, 1M function invocations, 100 GB Fast Data Transfer, 12 functions, ~100 deploys/day, deployment storage 10 GB; **non-commercial use only** | ~17 deploys/day, 1 function (`api/router.js`), pruned to 4 deployments | new pages: `/videos/`, episode pages, `/who/`, `/glossary/` | AI fields are written **in the same commit as the crawl**, so no extra deploys. The backfill is a few large commits, not hundreds. No new files in `api/`. Thumbnails via `/api/img` at `w=320` on shelves. **No ads or sponsorships** while on Hobby. |
| **Upstash Redis** (free) | ~500K commands/month (CLAUDE.md), 256 MB | engage/live/comments/push | comment checks: 1 read per run (~500/month); video made/shared counters | Counters go **inside the existing `engage` pipeline**; nothing new per page view. |
| **Azure Speech** (F0) | 0.5M neural TTS characters/month | clips cached at the CDN for a year, so each paragraph is charged once when first heard | spoken versions (P2-2), podcast host lines (P2-7), weekly recap (P2-11), videos with the cloud voice (P1-C) | **Check that the Speech resource's pricing tier is F0** (F0 stops at the quota; S0 bills). Spoken versions apply to **new posts only**, since changed text = new clips. On quota errors, `/api/tts` should fall back to the on-device voice (check today's behavior). Look at Azure's "Synthesized characters" metric monthly. |
| **Hugging Face** downloads | free, anonymous | voice models | Qwen GGUF + embedding model | Pinned revision + SHA-256; downloaded at most once per cache eviction. |
| **YouTube via `yt-dlp`** | free, no key | – | channel list, metadata, subtitles | YouTube sometimes blocks cloud IPs. **Free fallbacks:** the channel's RSS feed (`/feeds/videos.xml?channel_id=…`, newest 15, every run), then a YouTube Data API key (free 10K units/day; a Google Cloud project without billing). |
| **LLM APIs** (alternatives only) | GitHub Models free tier; Gemini/Groq free keys | – | only if local Qwen's Persian isn't good enough | Free tiers only, **never add billing**. Local Qwen on the runner stays the default. |
| Web Push, wsrv.nl, fxtwitter, cron-job.org | free | used | new-video push type | No change. |

**Still to verify:**
- Azure tier = F0.
- Whether a new Vercel deploy empties the CDN cache of `/api/tts` clips. If it does, every deploy (~17/day) re-synthesizes clips people replay, and Azure use could be several times what's needed. Compare the Azure metric with listens in `/admin/`.

---

## P0: fix first (small, concrete)

### P0-1. Mehrzad's videos are dropped when Gholam doesn't comment
- Cause: `src/lib/posts.ts` makes a post without `gholam` a `brief`, and a brief is only listed if its text is ≥50% Persian. A bare YouTube link isn't, so it's hidden.
- Fix: a YouTube post is always listed. Without Gholam, use the preview's title + description + thumbnail (i.ytimg.com, already allowed by `/api/img`). Later, P1-B writes a Persian summary for it.
- Test: 6543 appears on the home page and at `/p/6543/`.

### P0-2. Workflow fails when a queued run starts late
- What happened: run created 17:27, queued **74 min**, started 18:41. `actions/checkout@v4` with no `ref` checks out the SHA from *trigger time*. The run then re-crawled posts that later runs had already committed, which caused an add/add conflict on `data/posts/6559–6564.json`.
- Second bug: the retry loop in `site.yml` (`git pull --rebase … && git push`) never runs `git rebase --abort`, so attempts 2 and 3 fail on "unmerged files" and can't recover.
- Fix: `actions/checkout@v4` with `ref: main` in the build job; `git rebase --abort 2>/dev/null || true` before each retry.
- No data was lost: the next run picked the posts up.

### P0-3. Regenerate the GitHub token (the email)
- GitHub emailed to say a token needs regenerating. On 2026-11-17 ~16:00 UTC `/api/sync` still read GitHub fine, so the token is **expiring soon, not dead yet**. Renew it before the date in the email.
- Most likely `GITHUB_DISPATCH_TOKEN` (Vercel env). It's used by `/api/watch` (crawl as soon as the channel posts) and `/api/sync` (reader-triggered crawl). If it dies, new posts wait for the 3–5 h schedule.
- Steps (only you can do these):
  1. GitHub → Settings → Developer settings → Personal access tokens → the token named in the email → **Regenerate** (or a new fine-grained one: this repo only, *Actions: Read and write*, *Metadata: Read*, expiry 1 year).
  2. Vercel → khabar → Settings → Environment Variables → `GITHUB_DISPATCH_TOKEN` (Production) → paste the new value → Redeploy.
  3. Check: `curl https://khabar-ai.vercel.app/api/sync/` returns `{"running":…,"last":…}`, not an error.
  4. Put a calendar reminder 2 weeks before the new expiry.
- If the email instead names `VERCEL_TOKEN`'s GitHub side or a "token exposed" alert: revoke first, then replace.
- Follow-up (code): `/admin/` shows "last crawl" time and turns red when watch/sync get 401 from GitHub, so expiry is seen before readers notice.

### P0-4. Housekeeping
- Actions warn that Node 20 is deprecated: bump `actions/checkout@v4` → v5 and `actions/setup-python@v5` → v6 (and check `setup-node`).

---

## P1-B. Titles and categories by a free LLM: Qwen on GitHub's runner (do this before P1-A/P1-C; both reuse it)

### Why
- Titles are Gholam's first sentence: on the last 48 stories they average **163 characters**, 36 of 48 are over 120, and they're chatty («یه خبر امنیتی مهم درومده؛ به گزارش…»).
- Categories are keyword rules (`shape.TOPICS`, 32 topics): they miss context, and 3 recent stories have no tag.

### Approach: Qwen runs inside the workflow, model kept in the GitHub Actions cache
- **Free, no API key, no quota:** the repo is public, so runner minutes cost nothing. The model file is downloaded once from Hugging Face and then restored from `actions/cache` on every run (~20–40 s).
- **Engine:** `llama.cpp`'s `llama-server`, a pinned release binary for ubuntu-x64. It speaks the OpenAI API on `127.0.0.1:8080` and supports **JSON-schema-constrained output**, so the answer is always valid JSON. Topics are an enum of the 32 TOPICS, so the model can't invent a topic.
- **Model: a bake-off on the golden set (below), pick the best that fits the time budget:**

  | Candidate | File (Q4_K_M) | Expected speed on 4 vCPU (verify) |
  |---|---|---|
  | Qwen3-4B-Instruct-2507 | ~2.5 GB | ~20–40 s per post |
  | Qwen3-8B (non-thinking) | ~5 GB | ~45–90 s per post |
  | the newest small Qwen instruct at setup time | | |

  Pin the HF repo revision + SHA-256, the same discipline as the voices in `src/lib/voices.ts`. Cache key = the model's hash.
- **One script, three backends:** `pipeline/ai.py` reads `AI_URL` / `AI_MODEL`:
  - the runner's llama-server (default);
  - Ollama on the Mac (bigger Qwen, fast on Apple silicon) for the big backfill;
  - GitHub Models / another API as a quality upgrade if small Qwen's Persian disappoints.

### What the model returns (one call per post)
```json
{
  "title":  "Persian news headline, 40–90 chars, no «رفیق/ببین/سلام», keeps the main company/person",
  "short":  "≤45 chars, for story circles, push notifications, the rail",
  "topics": ["≤3, from the 32 TOPICS enum, most relevant first = the section"],
  "type":   "خبر | ابزار و محصول | پژوهش و مقاله | آموزش | نظر و تحلیل | ویدیوی مهرزاد",
  "video":  {"hook": "one line", "points": ["3 short points"], "why": "one line"},
  "share":  "2-line caption + 2–3 hashtags, for sharing the video/story"
}
```
- **Input:** Gholam's text (first ~1,500 characters), the source's English title, link domains, and the keyword tags as a hint. For a YouTube post with no Gholam: the video title + description.
- **Prompt:** a Persian system prompt with the style rules, plus ~5 real posts with hand-written ideal answers (few-shot).
- **`type` is the new category axis**, next to topics. It enables filters like «فقط ابزارها» (tools only) or «فقط مقاله‌ها» (papers only), and picks out Mehrzad's videos.

### Guard rails (the site never gets worse than today)
- Validation: title 25–95 chars, ≥60% Persian letters, no greeting words, and contains a name from the source if the source has one; topics ⊂ TOPICS. A failure retries once (temperature 0.2), then falls back to the current rules.
- Stored in the post: `"ai": {…, "model": "<name+quant>", "v": <prompt version>, "src": <hash of the input>}`. The model re-runs only when the input or the prompt version changes, so each post costs one call, ever, and is kept in git.
- **Time budget:** new posts are done inside the crawl job, newest first, max ~5 min per run; any leftover is done next run. The crawl/deploy never fails because of the LLM (`continue-on-error`, rules as fallback).
- **Backfill** of ~2,000 older posts: a manual workflow `ai-backfill.yml` (~300 posts per run, under the 6 h job limit), or one evening on the Mac with Ollama.

### On the site
- `posts.ts`: `title = ai.title ?? rules`; Gholam's first sentence becomes the lede under it. `tags = ai.topics ?? rules`; `ai.type` drives a new filter chip row.
- `ai.short` goes to the stories rail, push text and peek cards; feeds and JSON-LD use the AI title.
- `/admin/`: how many posts have an AI title vs the fallback, and which model.

### Quality check
- Golden set: ~40 real posts in `pipeline/tests/golden/` with hand-checked titles/topics/type.
- `python -m pipeline.ai --eval` prints topic precision/recall vs the keyword rules, title-rule pass rate, and seconds per post.
- Run it for the bake-off and on every prompt/model change; review 20 titles by eye before switching the site over.

---

## P1-A. Mehrzad's YouTube channel: its own section

Channel: **https://www.youtube.com/@mehrzad.samadi**

### Source of truth: `data/videos.json`
- A daily step in the workflow runs `yt-dlp --flat-playlist -J https://www.youtube.com/@mehrzad.samadi/videos` and `…/streams`. GitHub's runners can reach YouTube; the dev machine can't. Free, and no API key.
- Then full metadata for new ids only: title, number («NN. … [Persian]»), date, duration, thumbnail, description, chapters (description timestamps), links in the description (papers, GitHub).
- Each video is matched to its Telegram post (by YouTube id in the post's links), which brings Gholam's Persian summary.
- P1-B gives every video a Persian title, summary points and a category, also for episodes 1–41, which predate the crawl.
- What's in the data today: episodes 42–51 (posts 4538, 5022, 5166, 5272, 5614, 5809, 6108≈48, 6236, 6384, 6543) and «Live 1» (4891).

### On the site
- `/videos/`: the newest episode as a large hero, then shelves by category (sideways rows: thumbnail, episode number, duration, Persian title), then all episodes by number. Added to the tab bar/menu.
- Per-episode page: Persian summary, chapters, links from the description, related site news by shared topics, «تماشا در یوتیوب» button.
  - YouTube is filtered in Iran, so no embed by default: the summary is the value. The thumbnail goes through `/api/img`.
- Categories (a closed enum in the P1-B call, adjust freely): «مقاله‌خوانی» (papers), «تکنیک‌های مدل» (model techniques), «ایجنت و ابزار» (agents & tools), «رباتیک» (robotics), «گفتگو و مهمان» (interviews), «لایو» (live), «مهارت و مسیر شغلی» (skills & career).

### A new video is special, not just another story
- Home: a distinct wide card «ویدیوی تازه مهرزاد» with a red accent, pinned at the top for 48 h.
- Its own circle at the front of the stories rail.
- Push: its own notification type, also sent in "daily" mode.
- Feed `rss/videos.xml`, listed on `/feeds/`.
- Never hidden for lack of Gholam (P0-1).
- A new episode found by yt-dlp before Mehrzad posts it on Telegram still appears, from YouTube's data.

---

## P1-C. The news video maker: better and more useful

Today (`src/scripts/video.ts`): landscape 1280×720 only, reads up to 2,400 characters of Gholam's text (≈2–3 min), and opens with a 2.8 s logo intro. That's long for sharing, and the wrong shape for where people share in Iran (Instagram stories/reels, Telegram, WhatsApp status: all vertical).

1. **Vertical 9:16 (1080×1920) as the default on phones**, with landscape and square as options in the sheet («عمودی / افقی / مربع»).
   - Vertical layout: headline on top, picture in the middle third, captions large below.
   - The drawing code is already in one `painter()`; give it a layout per shape.
2. **Short by default, ≤60 s:** a hook, 3 points and «چرا مهمه؟», from P1-B's `ai.video`. «نسخه کامل» keeps today's full read.
3. **Hook in the first second:** the short title over the picture from frame 1. The logo becomes a corner watermark plus the closing card; drop the 2.8 s intro.
4. **Credibility on screen:** "Source: TechCrunch · 26 Aban" (from the post's links and date) on the first scene and the closing card.
5. **Ready to post:**
   - P1-B's `share` caption is copied with the file (`navigator.share` text) and shown with a «کپی متن» (copy text) button.
   - The first frame works as a cover, so Telegram and Instagram show a good preview.
6. **Instant again:** keep a made video in Cache Storage by (post, shape, voice), so sharing it twice doesn't rebuild it; show «ساخته شده» (made).
7. **New kinds of video:**
   - **«۶۰ ثانیه خبر امروز»** (today in 60 seconds): one tap from the home brief, vertical, the 24-hour summary's top 5 items.
   - **Teaser for each new Mehrzad episode:** thumbnail, 3 Persian points, «تماشا در یوتیوب @mehrzad.samadi».
8. **Know if it's used:** count "made" and "shared" per format in the existing `engage` pipeline (no extra Redis calls), shown in `/admin/`.
- Keep: on-device only, iOS gesture rules, the MediaRecorder fallback (CLAUDE.md "Gotchas").
- Test with Playwright: one vertical and one landscape file, checking frame size, duration ≤ 65 s and that it has sound.

---

## P1-D. Word-by-word highlighting while the news is read aloud, everywhere

### Today
- The story page lights the **whole paragraph** (`.is-speaking` in `reader.ts`), and the morning brief lights the whole list item.
- The /today/ player, the playlist, the week's top and the listen bar show no text at all.
- Word timing exists only in the video maker (`src/lib/align.ts` on the clip's sound).

### 1. Timings: one module for every voice (`src/scripts/words.ts`)
For each spoken line it gives `Span[]` (word → start/end in the clip), plus `wordAt(t)` by binary search.

| Voice | How words are timed |
|---|---|
| Cloud `/api/tts`, remote, offline-saved clips | fetch the clip → `decodeAudioData` → `align()`; cached by clip URL (memory + `sessionStorage`), so it's done once per paragraph |
| On-device voice (sherpa worker) | the worker already has the PCM: run `align()` in the worker and send the spans with the clip |
| Device voice (`speechSynthesis`) | `boundary` events (`charIndex`) where the browser fires them. Otherwise an estimate: `align.ts` weights × this voice's speed (learned from earlier utterances' lengths), reset at each sentence start, so errors never build up |

- Playback clock: `audio.currentTime` (already rate-aware), read in a `requestAnimationFrame` loop only while playing and the tab is visible. The DOM changes **only when the word changes**.
- Lead of ~60 ms (the highlight lands just before the sound, which feels in sync); tuned per engine.

### 2. Look: designed, not just a yellow box
- **A gliding pill:** one absolutely positioned element per text block, moved with `transform`/`width` to the current word's `Range.getClientRects()`. It slides smoothly from word to word (~120 ms ease-out), and on a line break it fades out and in rather than sliding across the line. Soft `--accent-soft` fill, rounded, a faint glow in dark mode; RTL-correct, including English words inside Persian lines (bidi rects).
- **Read-along ink:** in the paragraph being read, words already said are full ink and words still to come are slightly muted. Done with the **CSS Custom Highlight API** (`CSS.highlights` + `::highlight(tts-ahead)`), so **no spans in the page's HTML**. That keeps per-page markup lean, as CLAUDE.md requires, since it's multiplied by every post.
- The paragraph tint stays, softer, as context.
- `prefers-reduced-motion`: no glide or fade, the pill just jumps.
- The new colors become tokens at the top of `global.css`, in light and dark.
- Fallback for browsers without the Highlight API: wrap only the paragraph being read in word spans at runtime, and unwrap it after.
- Follows the reader's text size/spacing settings and reading mode: positions are recomputed on `ResizeObserver` / font load / settings change.

### 3. Where it shows
1. **Story page:** headline and text. **Tap a word to jump there** (seeks the clip to that word's start; today tap jumps to the paragraph). Auto-scroll keeps the current line in a comfortable band, still only when the reader hasn't scrolled in the last 5 s.
2. **Home morning brief:** word highlight inside the item being read.
3. **Listen bar (`ListenBar.astro`), on every page and in the shell frame:** a one-line live caption of the sentence being said, with the current word lit. This covers the playlist, the week's top and the brief when their text isn't on screen.
4. **/today/ player:** with «روایت» on, a 2-line caption at the bottom of the scene, Instagram-caption style, word lit, over a soft gradient for legibility on any picture.
5. **Shell frame:** the top window plays and the framed page highlights. Use the same relayed-documents path `speech.ts` already uses (`relatedDocs()`).
6. **Video (P1-C):** shares the same timings module, so the video's lit words and the page's match.

### 4. Accuracy and checks
- A labeled set: ~10 short clips per voice family (cloud + each on-device family) with hand-marked word starts in `tests/fixtures/`.
- `tests/align.test.mjs` asserts median error < 80 ms and p90 < 150 ms. Tune `align.ts` weights against it.
- Playwright (Chrome + WebKit, against `npm run serve`): start listening on a story, check that the pill moves across ≥10 words in order, the tap-a-word jump works, no layout shift, and dark mode.
- Real iOS Safari (Simulator, see CLAUDE.md): the highlight follows after a lock-screen pause/resume.
- Setting «هایلایت کلمه‌ها» (highlight words), on by default, in the reader settings.
- `aria-live` is not used for words (screen readers would read every word twice).

---

## P2. More from Qwen (builds on P1-B's runner setup)

**Limit:** the model runs only while the workflow runs (batch, ~30 s per post), never as a server. So: nothing real-time (chat replies, answering readers). Everything below is worked out once and saved in `data/`.

### How the work is split (so the time per post stays known)
| Call | When | What it returns |
|---|---|---|
| **A. Core** (P1-B's call, extended) | every new post | title, short, topics, type, video, share **+ importance, entities, terms, simple, quiz** (items 5, 6, 8, 9, 10) |
| **B. Speech** | posts with Latin letters/digits | only the replacements, not a rewritten text (item 2) |
| **C. Translate** | only when Gholam has no usable comment | a Persian story (item 1) |
| **D. Embeddings** | every new post | a vector (Qwen3-Embedding-0.6B, ~0.2 s) (item 4) |
| **E. Daily / weekly** | the 04:12 UTC run / once a week | podcast host lines, weekly recap (items 7, 11) |
| **F. Comments** | every run, new comments only | a flag (item 12) |

### 1. Translation when Gholam is silent or fails
- When `usable_gholam()` is None after `GHOLAM_POLL_HOURS`, or right away for a YouTube post: Qwen writes a Persian story (lede + 2–4 paragraphs + «چرا مهمه؟») from the tweet, article or video description.
- Stored as `ai.story`, shown with the label «ترجمه خودکار» (automatic translation). If Gholam comments later, his text replaces it.
- Ends the "post hidden for lack of a translation" problem (episode 51) for good. The `brief` kind stays only for posts with nothing to translate.

### 2. A spoken version for the voices
- Call B returns `[{from, to}]` replacements only, e.g. `GPT-5` → «جی‌پی‌تی پنج», `$2.5B` → «دو و نیم میلیارد دلار», `Anthropic` → «آنتروپیک», `SWE-bench` → «اس‌دبلیو‌ای بنچ».
- A shared lexicon `data/lexicon.json` keeps every answer, so each term is asked once ever and pronounced the same everywhere. Deterministic code handles plain numbers and dates (no model needed).
- card.json gets `spoken` lines next to the shown lines. `/api/tts`, the on-device voice and the device voice say `spoken`, and the page shows the original.
- Word highlighting (P1-D) maps spoken words back to shown words through the replacements: one shown word can be several spoken ones.
- Check: listen to 20 stories per voice before and after; `tests/` covers the mapping.

### 3. Full summaries of Mehrzad's videos from their subtitles
- `yt-dlp --write-auto-subs --sub-langs fa,en --skip-download` for new episodes. The subtitles go in `data/videos/<id>.vtt`, or are dropped after use to save space.
- Qwen, in chunks of the transcript: a Persian summary, 5–8 key points, and Persian chapter titles with times (or translated description chapters when they exist).
- The episode page (P1-A) shows them, and «تماشا از اینجا» (watch from here) links open YouTube at each chapter's time.

### 4. Real "related news" + duplicates grouped
- Qwen3-Embedding-0.6B (GGUF, `llama-server --embedding`, cached like the main model).
- Vectors live in the Actions cache, not in git; they're cheap to rebuild if evicted.
- Saved in each post: `ai.related` (top 5 ids by meaning, recent first) and `ai.cluster` (posts within ~48 h that are very similar, e.g. 6558/6559/6572 from OpenAI).
- Site: a cluster shows as one story with «به‌روزرسانی‌ها» (updates) under it in the timeline, and the others stay reachable. `related()` in `posts.ts` uses `ai.related`, falling back to tag overlap.
- Tune the similarity threshold on real pairs; a wrong merge is worse than none.

### 5. Jargon explained
- Call A returns `terms`: technical words in the story, each with a one-line Persian explanation.
- Shared glossary `data/glossary.json`: the first good explanation wins, and is editable by hand.
- Story page: the term gets a dotted underline (at runtime, from card.json, not in the HTML) and a tap opens a small card.
- `/glossary/` page lists all terms A–Z / الفبا, each with its stories.

### 6. People and companies pages
- Call A returns `entities`: `{name_en, name_fa, kind: person|company|model|product}`.
- `data/entities.json` fixes one Persian spelling per entity, and is editable.
- `/who/<slug>/` pages: everything about OpenAI, Altman, Qwen…, with a follow button reusing `follow.ts`.
- Can later replace part of the hand-kept TOPICS keyword lists.

### 7. Podcast host lines for the daily playlist
- In the morning run: a short intro («صبح بخیر، امروز ۱۲ خبر داریم؛ از…», "good morning, we have 12 stories today…"), one-sentence links between stories, and an outro.
- Stored in `data/daily/<day>.json`. `playlist.ts` speaks them between the stories, with the same voice.

### 8. "Most important today"
- Call A returns `importance` 1–5 with a fixed rubric: big lab release / policy / large money = high; opinion or small tool = low.
- Home: the day's top story as the hero, and a «حتماً بخوانید» (must read) badge on 4–5.
- The /today/ stories can offer the order «مهم‌ترین اول» (most important first) next to newest/oldest.

### 9. «به زبان ساده» (in simple words)
- Call A returns `simple`: 2 plain sentences, only for stories it rates technical (else null).
- A small collapsible box under the lede.

### 10. A quiz question per story
- Call A returns `quiz`: `{q, options[3], answer}` from the story's own text.
- At the end of a story page: one tap answers, +points in `game.ts` (local, like today's points), plus a «کنجکاو» (curious) badge for 10 correct.
- No server calls (Upstash budget).

### 11. A Persian weekly recap
- Weekly workflow (Friday morning Tehran): from the week's top-viewed (`card.json`, `_stats.js`) + most important stories, Qwen writes «هفته‌ای که گذشت» (the week that was), ~8 items.
- Stored in `data/weekly/<week>.json`, shown at the top of `/week/`, sent as a push in "daily" and "all" modes, and readable aloud.

### 12. Comment checks
- Each run reads comments added since the last check (one Upstash call), and Qwen flags insults, spam and off-topic.
- Flags go to `/admin/` as «بررسی خودکار» (automatic check). It never hides a comment by itself: the owner decides, as with reports.
- Needs `KV_REST_API_URL` / `KV_REST_API_TOKEN` as GitHub secrets (read + flag only).

### Time budget (verify in the P1-B bake-off)
- A bigger core call (~250 output tokens) is about +15–25 s per post on a 4B model; speech replacements are usually a few seconds; translation (rare) is ~1 min; embeddings are negligible.
- At ~20 posts/day that's well under 30 min/day of free runner time.
- The per-run 5 min cap still holds: leftovers go to the next run, newest first.

---

## Order of work
1. **P0-1 + P0-2 + P0-4:** one small PR (video #51 visible, workflow fixes).
2. **P0-3:** you regenerate the token in GitHub and Vercel (before the date in the email).
3. **P1-B:** `pipeline/ai.py` + llama-server + cache in the workflow, golden set + bake-off, then switch titles/topics/type on the site, then backfill.
4. **P1-A:** `data/videos.json` from @mehrzad.samadi, `/videos/`, new-video treatment.
5. **P1-D:** word timings module + gliding highlight on the story page first, then the listen bar caption, /today/ captions, the brief. Independent of P1-B, so it can run in parallel.
6. **P1-C:** vertical + short video, share caption, «۶۰ ثانیه خبر امروز», episode teasers (reuses P1-B text and P1-D timings).
7. **P2, in this order:**
   - **First:** 1 (translation fallback), 2 (spoken version), 4 (related + duplicates). Biggest effect, cheapest.
   - **Then:** 3 (video summaries, with P1-A), 8 (importance), 5 (glossary), 6 (entity pages).
   - **Last:** 7 (podcast host lines), 9 (in simple words), 10 (quiz), 11 (weekly recap), 12 (comment checks).

## Open questions
- Which token does the GitHub email name, and its expiry date? (Assumed: `GITHUB_DISPATCH_TOKEN`.)
- `type` and video categories: OK with the proposed lists?
- Should AI titles replace Gholam's first sentence everywhere, or only on cards/feeds while the story page keeps his sentence as the headline?

## 2026-11-25 — English digits/words + home front panel (in progress)
- Done: English pages no longer show Persian numbers/words: `core.ts` `fmtNum`/`compact` follow `<html lang>` (`isEn`, `L(fa, en)`);
  game.ts «تازه» badge + «seen» divider, app.ts save-button label, CSS counters (`.brief-list`, `.st-top`) decimal on `:root[lang=en]`.
- Done: `Masthead.astro` is now the **front panel** on both homes: compact head (live line, name, 4 small stats) + the lead story
  (16:9 picture, big headline) + «مهم‌ترین‌ها»/Top stories (4, `src/lib/front.ts` picks lead/top for fa and en) + ways in;
  the lead's picture lights the panel (`--glow`). `Lead.astro` removed. Tests pass (86).
- Done (later the same day): screenshots desktop/mobile/dark on both homes — the top list no longer stretches to the lead's
  height on desktop (`.front-top { align-self: start }`); leak scan (Playwright, visible text + aria-label/title/placeholder
  with Persian letters) on /en/, /en/page/2/, two /en/p/<id>/, a topic, /en/topics/, /en/videos/, about, archive,
  investigate: none besides the intended «فا»/«فارسی» links (`lang="fa"`), no script errors; SEO on the homes: title/description
  lengths, WebSite + NewsMediaOrganization + WebPage JSON-LD parse, the lead's picture `fetchpriority="high"`.
- Done: English fallback headline (`en.ts headline`) split only before a capital, so an all-lower-case tweet became a
  3-sentence «…» headline (6732, the English home's lead): sentences now start with any letter (abbreviations, initials and
  list numbers joined back), and an all-lower-case first word is capitalised. 146 of 1,903 English headlines changed, all
  shorter/cleaner.

## 2026-12-23: the English edition's words and search, listening everywhere
- [x] English glossary, word cards and `/en/glossary/`; real English search at `/en/search/`; no Persian text on English pages.
- [x] One player for both editions (story, brief, today, week); paragraphs no longer talk over each other; headlines not said twice; Latin names said right in the playlist.
- [x] `/podcast/`: speed, errors, one sound at a time; skipped days are made later. Host lines (`pipeline/daily.py`): rewritten as the day grows, no count or time of day.
- [ ] New English terms by the model (a small step like `pipeline/glossary.py`): `data/glossary-en.json` is edited by hand for now.

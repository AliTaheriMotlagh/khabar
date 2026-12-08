"""scripts/json-merge.py: the git merge driver for data/**/*.json (two runs saving the same post)."""
import importlib.util
import json
import os
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("json_merge", ROOT / "scripts" / "json-merge.py")
jm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(jm)


def test_keys_changed_on_each_side_both_kept():
    o = {"id": 1, "text": "a", "media": ["u1"]}
    a = {"id": 1, "text": "a", "media": ["u2"]}  # the crawl refreshed a signed URL
    b = {"id": 1, "text": "a", "media": ["u1"], "ai": {"title": "t"}}  # the model's headline
    assert jm.merge(o, a, b) == {"id": 1, "text": "a", "media": ["u2"], "ai": {"title": "t"}}


def test_nested_and_deleted_keys():
    o = {"ai": {"title": "x", "v": 1, "old": 1}}
    a = {"ai": {"title": "x", "v": 1, "old": 1, "x": {"status": "رسمی"}}}
    b = {"ai": {"title": "y", "v": 2}}
    assert jm.merge(o, a, b) == {"ai": {"title": "y", "v": 2, "x": {"status": "رسمی"}}}


def test_both_changed_takes_the_side_applied():
    assert jm.merge({"t": 1}, {"t": 2}, {"t": 3}) == {"t": 3}


def test_lists_by_identity():
    o = {"terms": [{"term": "a", "def": "1"}, {"term": "b", "def": "2"}]}
    a = {"terms": [{"term": "a", "def": "1", "gv": 1}, {"term": "b", "def": "2"}, {"term": "c"}]}
    b = {"terms": [{"term": "a", "def": "1"}, {"term": "b", "def": "2", "gv": 1}, {"term": "d"}]}
    assert jm.merge(o, a, b) == {"terms": [{"term": "a", "def": "1", "gv": 1}, {"term": "b", "def": "2", "gv": 1},
                                           {"term": "d"}, {"term": "c"}]}


def test_format_kept():
    v = {"a": [1, 2.0], "ب": "پ"}
    for text in (json.dumps(v, ensure_ascii=False, indent=1) + "\n", json.dumps(v, ensure_ascii=False, indent=0) + "\n",
                 json.dumps(v, ensure_ascii=False, separators=(",", ":")) + "\n"):
        assert jm.dump_like(v, text, json.loads(text)) == text


def _git(cwd, *args):
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True,
                          env={**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t",
                               "GIT_COMMITTER_EMAIL": "t@t"}).stdout


def test_rebase_of_two_runs_saving_one_post(tmp_path):
    origin, work = tmp_path / "origin", tmp_path / "work"
    post = {"id": 6946, "text": "x", "media": [{"url": "https://cdn/a?sig=1"}], "views": 10}
    save = lambda d, p: (d / "data/posts").mkdir(parents=True, exist_ok=True) or (d / "data/posts/6946.json").write_text(
        json.dumps(p, ensure_ascii=False, indent=1) + "\n", "utf-8")
    origin.mkdir()
    _git(origin, "init", "-q", "-b", "main")
    (origin / ".gitattributes").write_text("data/**/*.json merge=json\n")
    save(origin, post)
    _git(origin, "add", "-A")
    _git(origin, "commit", "-qm", "base")
    _git(tmp_path, "clone", "-q", str(origin), str(work))
    _git(work, "config", "merge.json.driver", f"python3 {ROOT / 'scripts/json-merge.py'} %O %A %B")
    # main moves on: another run refreshed the media URL and the view count
    save(origin, {**post, "media": [{"url": "https://cdn/a?sig=2"}], "views": 12})
    _git(origin, "commit", "-qam", "crawl")
    # this run: the model's headline, written next to the same lines
    save(work, {**post, "ai": {"title": "تیتر"}})
    _git(work, "commit", "-qam", "ai")
    _git(work, "pull", "--rebase", "-q", "origin", "main")
    got = json.loads((work / "data/posts/6946.json").read_text("utf-8"))
    assert got == {**post, "media": [{"url": "https://cdn/a?sig=2"}], "views": 12, "ai": {"title": "تیتر"}}

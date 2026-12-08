#!/usr/bin/env python3
"""Git merge driver for data/**/*.json: a three-way merge by key instead of by line.

Two workflows often save the same post at once (the crawl refreshes its media URLs, the backfill adds `ai`), and a
line merge of JSON conflicts on them, so the commit was dropped and that work was lost. Here a key one side changed
keeps that side's value; dicts are merged key by key; lists of dicts with an identity key (id, slug, term) item by
item; a value both sides changed differently takes the side being applied (%B: in a rebase, this run's commit).
The result is written back in the file's own format (indent 1, indent 0 or compact, as the pipeline wrote it).

Setup (scripts/commit-data.sh and the workflows do it): .gitattributes `data/**/*.json merge=json` and
  git config merge.json.driver 'python3 scripts/json-merge.py %O %A %B'
Exit 0 = merged into %A; anything else = git falls back to a conflict.
"""
import json
import sys

MISSING = object()
IDS = ("id", "slug", "term")


def _key_of(items):
    """The identity key every item of these lists carries, unique in each list; None if there's none."""
    for k in IDS:
        ok = True
        for lst in items:
            seen = set()
            for x in lst:
                if not isinstance(x, dict) or k not in x or not isinstance(x[k], (str, int)) or x[k] in seen:
                    ok = False
                    break
                seen.add(x[k])
            if not ok:
                break
        if ok:
            return k
    return None


def merge(o, a, b):
    if a == b:
        return a
    if a == o:
        return b
    if b == o:
        return a
    if isinstance(a, dict) and isinstance(b, dict):
        base = o if isinstance(o, dict) else {}
        out = {}
        for k in list(a) + [k for k in b if k not in a]:
            v = merge(base.get(k, MISSING), a.get(k, MISSING), b.get(k, MISSING))
            if v is not MISSING:
                out[k] = v
        return out
    if isinstance(a, list) and isinstance(b, list) and a and b:
        base = o if isinstance(o, list) else []
        k = _key_of([base, a, b])
        if k:
            om = {x[k]: x for x in base}
            am = {x[k]: x for x in a}
            bm = {x[k]: x for x in b}
            out = []
            for x in b:
                v = merge(om.get(x[k], MISSING), am.get(x[k], MISSING), x)
                if v is not MISSING:
                    out.append(v)
            out += [x for x in a if x[k] not in bm and x[k] not in om]  # added on the other side only
            return out
    return b


def _formats():
    for indent in (1, 0, 2, None):
        for sort_keys in (False, True):
            if indent is None:
                for seps in ((",", ":"), (", ", ": ")):
                    yield dict(ensure_ascii=False, separators=seps, sort_keys=sort_keys)
            else:
                yield dict(ensure_ascii=False, indent=indent, sort_keys=sort_keys)


def dump_like(value, original_text, original_value):
    """Serialize value the way original_text was written (the format that reproduces it exactly)."""
    body = original_text.rstrip("\n")
    tail = original_text[len(body):]
    for fmt in _formats():
        if json.dumps(original_value, **fmt) == body:
            return json.dumps(value, **fmt) + tail
    return json.dumps(value, ensure_ascii=False, indent=1) + "\n"


def main(argv):
    o_path, a_path, b_path = argv[1:4]
    texts = []
    for p in (o_path, a_path, b_path):
        with open(p, encoding="utf-8") as f:
            texts.append(f.read())
    try:
        o = json.loads(texts[0]) if texts[0].strip() else MISSING
        a = json.loads(texts[1])
        b = json.loads(texts[2])
    except ValueError:
        return 1
    result = merge(o, a, b)
    if result is MISSING:
        return 1
    with open(a_path, "w", encoding="utf-8") as f:
        f.write(dump_like(result, texts[2], b))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))

#!/usr/bin/env python3
"""Learning Hub page: build hub/index.html from its parts in hub/src, or split a page into parts.

The page that is served is still ONE file, hub/index.html. Since 17 Dec 2026 its source is kept as parts in hub/src:
shell.html is the page with the body of every large <style> and <script> block replaced by a marker, and each marker
names the file that holds that body. Building puts the bodies back, byte for byte.

  python3 tools/hub_build.py                 build hub/index.html from hub/src
  python3 tools/hub_build.py --check         build in memory and compare with hub/index.html (exit 1 when they differ)
  python3 tools/hub_build.py --out FILE      build to another file
  python3 tools/hub_build.py --src DIR       use another parts folder
  python3 tools/hub_build.py --split FILE    split a page into parts (writes --src; refuses unless the parts rebuild FILE exactly)

Work on a part, build, run the test gate on the built file, then commit the part and hub/index.html together.
Never edit hub/index.html by hand: the push hook refuses a push where it differs from what the parts build.
Everything is handled as bytes, so no line ending or encoding is changed.
"""
import hashlib
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
MARK = re.compile(rb"/\*@@HUB_PART ([A-Za-z0-9._-]+)@@\*/")
BLOCK = re.compile(rb"<(script|style)\b[^>]*>")
SMALL = 400          # a block shorter than this stays in shell.html
# file names for the blocks, in page order, chosen from the first words of each block; a block that matches none
# gets a numbered name. The number in front is the order in the page.
NAMES = [
    (rb"/\* Layout: one phone-first column", "styles.css"),
    (rb"window.HUB_PASSAGES", "data-passages.js"),
    (rb"var supabase=", "vendor-supabase.js"),
    (rb"/\* Hosted backend for the Learning Hub", "backend.js"),
    (rb"/\* Learning Hub answer checker", "checker.js"),
    (rb"/\* Hub core:", "core.js"),
    (rb"/\* Today:", "today.js"),
    (rb"/\* Math: lesson list", "math.js"),
    (rb"/\* Reading trainer", "reading.js"),
    (rb"/\* Read and write:", "readwrite.js"),
    (rb"/\* Research:", "research.js"),
    (rb"/\* Progress: the parent", "progress.js"),
    (rb"/\* Parent:", "parent.js"),
    (rb"/\* Answer book", "answers.js"),
    (rb"/\* Hosted-only parts", "hosted.js"),
    (rb"/\* Design refresh", "design.js"),
    (rb"/\* Learning time:", "learntime.js"),
    (rb"/\* Science lab:", "science.js"),
    (rb"/\* Writing and Science and research tabs", "tabs.js"),
    (rb"/\* Progress cards", "cards.js"),
    (rb"/\* Highlights first", "highlights.js"),
    (rb"/\* Helper walkthroughs", "walks.js"),
    (rb"/\* Math helper", "helper.js"),
    (rb"/\* Scratch pad beside each question", "pad.js"),
    (rb"/\* 17 Dec 2026: keep pinned items on the screen", "viewport.js"),
    (rb"/\* 17 Dec 2026: an open page moves to the new version", "fresh.js"),
    (rb"/\* Study alerts", "alerts.js"),
]


def sha(b):
    return hashlib.sha256(b).hexdigest()


def blocks(page):
    """Top-level <style> and <script> blocks, as (tag, body start, body end)."""
    out, pos = [], 0
    while True:
        m = BLOCK.search(page, pos)
        if not m:
            return out
        tag = m.group(1)
        end = page.find(b"</" + tag + b">", m.end())
        if end < 0:
            raise SystemExit("no closing tag for <%s> at byte %d" % (tag.decode(), m.start()))
        out.append((tag, m.end(), end))
        pos = end + len(tag) + 3


def build(src):
    shell = open(os.path.join(src, "shell.html"), "rb").read()
    used = []

    def put(m):
        name = m.group(1).decode()
        used.append(name)
        return open(os.path.join(src, name), "rb").read()

    page = MARK.sub(put, shell)
    if len(used) != len(set(used)):
        raise SystemExit("a part is named twice in shell.html")
    extra = sorted(set(f for f in os.listdir(src) if f.endswith((".js", ".css"))) - set(used))
    if extra:
        raise SystemExit("parts in %s that shell.html does not name: %s" % (src, ", ".join(extra)))
    return page, used


def split(page, src):
    if MARK.search(page):
        raise SystemExit("the page already contains a part marker")
    os.makedirs(src, exist_ok=True)
    old = [f for f in os.listdir(src) if f.endswith((".js", ".css")) or f == "shell.html"]
    shell, last, n, seen, parts = [], 0, 0, set(), {}
    for tag, a, b in blocks(page):
        body = page[a:b]
        if len(body) < SMALL:
            continue
        n += 1
        head = body.lstrip()[:200]
        base = next((nm for pat, nm in NAMES if re.match(pat, head)), None) or ("block." + ("css" if tag == b"style" else "js"))
        name = "%02d-%s" % (n, base)
        if name in seen:
            raise SystemExit("two blocks would get the name " + name)
        seen.add(name)
        parts[name] = body
        shell.append(page[last:a])
        shell.append(b"/*@@HUB_PART " + name.encode() + b"@@*/")
        last = b
    shell.append(page[last:])
    for f in old:
        os.remove(os.path.join(src, f))
    open(os.path.join(src, "shell.html"), "wb").write(b"".join(shell))
    for name, body in parts.items():
        open(os.path.join(src, name), "wb").write(body)
    again, used = build(src)
    if again != page:
        raise SystemExit("split failed: the parts do not rebuild the page byte for byte")
    return used


def main(argv):
    src, out, check, split_from = os.path.join(ROOT, "hub", "src"), os.path.join(ROOT, "hub", "index.html"), False, None
    it = iter(argv)
    for a in it:
        if a == "--check":
            check = True
        elif a == "--src":
            src = next(it)
        elif a == "--out":
            out = next(it)
        elif a == "--split":
            split_from = next(it)
        else:
            raise SystemExit(__doc__)
    if split_from:
        page = open(split_from, "rb").read()
        used = split(page, src)
        print("split %s (%d bytes, sha256 %s) into shell.html and %d parts in %s" % (split_from, len(page), sha(page)[:16], len(used), src))
        return 0
    page, used = build(src)
    if check:
        cur = open(out, "rb").read()
        if cur != page:
            print("DIFFERENT: %s (sha256 %s) is not what %s builds (sha256 %s)" % (out, sha(cur)[:16], src, sha(page)[:16]))
            return 1
        print("same: %s is what %d parts build (%d bytes, sha256 %s)" % (out, len(used), len(page), sha(page)[:16]))
        return 0
    open(out, "wb").write(page)
    print("built %s from %d parts (%d bytes, sha256 %s)" % (out, len(used), len(page), sha(page)[:16]))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

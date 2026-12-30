"""Reads documents, the links between them, and Git history. Used by kbmap.py and kb.py."""
import bisect, os, re, subprocess
from collections import defaultdict
from pathlib import PurePosixPath
from urllib.parse import unquote, urlparse

DOC_EXT = {".md", ".mdx", ".markdown", ".rst", ".adoc", ".txt"}
SKIP = {".git", "node_modules", "vendor", "dist", "build", ".venv", "venv", "__pycache__", ".kbmap", "site-packages", "third_party"}
STATE = ".kbmap"
DEFAULT = {
    "default_cycle_days": 180,
    "cycles": {"*policy*": 365, "*polic*/*": 365, "*reference*": 365, "*glossary*": 730, "*concept*": 730,
               "*pricing*": 90, "*adr*/*": 3650, "*changelog*": 3650, "*release-notes*": 3650, "*archive*/*": 3650},
    "keep": ["*runbook*", "*incident*", "*emergency*", "*disaster*", "*recovery*", "*security*", "*evacuation*"],
    "exclude": ["LICENSE*", "*/LICENSE*", "*requirements*.txt", "*CMakeLists.txt", "*robots.txt", "*/fixtures/*", "*/testdata/*", "tests/*", "test/*", "*/tests/*", "*graphify-out/*"],
    "high_reads_top_pct": 30, "high_refs_top_pct": 30,
}
DAY = 86400

# ---------- reading documents ----------
RX_MD = re.compile(r"!?\[[^\]]*\]\(\s*<?([^)\s>]+)")
RX_MDREF = re.compile(r"^\s{0,3}\[[^\]]+\]:\s*<?(\S+?)>?(?:\s|$)", re.M)
RX_HREF = re.compile(r"(?:href|src)=[\"']([^\"'{}]+)[\"']")
RX_WIKI = re.compile(r"\[\[([^\]|#\n]+)")
RX_RSTDOC = re.compile(r":doc:`(?:[^`<]*<)?([^`>]+)>?`")
RX_RSTREF = re.compile(r":ref:`(?:[^`<]*<)?([^`>]+)>?`")
RX_LABEL = re.compile(r"^\.\. _([^:\n]+):\s*$", re.M)
RX_RSTLINK = re.compile(r"`[^`<]*<([^`>\s]+)>`_")
RX_PATH = re.compile(r"(?<![\w/.:@-])((?:\.{0,2}/)?(?:[\w.@-]+/)+[\w.@-]+\.[A-Za-z]{1,5})(?![\w/])")
RX_FENCE = re.compile(r"^(```|~~~).*?^\1", re.M | re.S)
CODE_EXT = {".py", ".js", ".ts", ".tsx", ".jsx", ".go", ".rs", ".java", ".kt", ".c", ".h", ".cc", ".cpp", ".rb", ".sh", ".cs", ".php",
            ".yml", ".yaml", ".toml", ".json", ".sql", ".proto", ".tf", ".html", ".css", ".vue", ".swift", ".cfg", ".ini"}


def clean(h):
    return re.sub(r"\s*\{\s*#[^}]*\}|[`*]", "", h).strip(" #")


def title_of(path, text):
    m = re.search(r"^title:\s*[\"']?(.+?)[\"']?\s*$", text[:1500], re.M) if text.startswith("---") else None
    m = m or re.search(r"^#\s+(.+)", text[:4000], re.M) or re.search(r"^([^\n]{3,90})\n[=]{3,}\s*$", text[:4000], re.M)
    return clean(m.group(1))[:120] if m else PurePosixPath(path).stem


def norm(p):
    p = os.path.normpath(p).replace("\\", "/")
    return "" if p == "." else p


class Resolver:
    """Turns the many ways docs link to each other into repository paths."""
    def __init__(self, allpaths, docs):
        self.all = set(allpaths); self.docs = set(docs); self.dirs = set()
        self.tail = defaultdict(list)
        for p in self.all:
            q = PurePosixPath(p)
            for d in q.parents:
                self.dirs.add(str(d))
            self.tail[q.name].append(p)
        self.stem = defaultdict(list)
        for p in self.docs:
            q = PurePosixPath(p); self.stem[q.stem.lower()].append(p)
            if q.stem.lower() in ("index", "readme", "_index"):
                self.stem[q.parent.name.lower()].append(p)

    def variants(self, p):
        yield p
        b = p[:-5] if p.endswith(".html") else p
        for e in (".md", ".mdx", ".rst", ".adoc", ".txt", ".markdown"):
            yield b + e
        for i in ("index.md", "README.md", "_index.md", "index.mdx", "index.rst", "index.txt"):
            yield f"{b}/{i}" if b else i

    def exact(self, p):
        return next((v for v in self.variants(p) if v in self.all), None)

    def link(self, src, target):
        """-> (resolved path or None, is_local, checkable)"""
        u = urlparse(target)
        if u.scheme or target.startswith(("#", "//", "{", "$", "<")) or "{{" in target or "@" in target:
            return None, False, False
        t = unquote(u.path)
        if not t:
            return None, False, False
        here = str(PurePosixPath(src).parent)
        if t.startswith("/"):
            hit = self.exact(norm(t.strip("/"))) or self.suffix(t.strip("/"))
            return hit, True, False          # site-absolute: cannot prove it is broken
        for base in (here, str(PurePosixPath(src).with_suffix(""))):   # some sites serve page/ as a folder
            c = norm(os.path.join(base, t.rstrip("/")))
            hit = self.exact(c) if not c.startswith("..") else None
            if hit:
                return hit, True, True
            if c in self.dirs:
                return None, False, False
        # only a link with a document extension is written as a file path, so only that is provably broken
        return self.suffix(t.lstrip("./")), True, PurePosixPath(t).suffix.lower() in DOC_EXT

    def suffix(self, t):
        t = norm(t)
        if t.count("/") < 1:
            return None
        for v in self.variants(t):
            c = [p for p in self.tail.get(PurePosixPath(v).name, ()) if p.endswith("/" + v)]
            if len(c) == 1:
                return c[0]
        return None

    def wiki(self, name):
        c = self.stem.get(PurePosixPath(name.strip()).stem.lower().replace(" ", "-")) or self.stem.get(PurePosixPath(name.strip()).stem.lower())
        return c[0] if c else None


def analyse(texts, allpaths):
    """texts: {path: text}. Returns {path: dict(title, refs, broken, names)}"""
    rs = Resolver(allpaths, texts)
    out = {p: dict(title=title_of(p, t), refs=0, broken=[], names=set(), words=len(t.split())) for p, t in texts.items()}
    labels = {}
    for p, t in texts.items():
        if p.endswith((".rst", ".txt")):
            for l in RX_LABEL.findall(t):
                labels[l.strip("`").lower()] = p
    inbound = defaultdict(set)
    for p, t in texts.items():
        prose = RX_FENCE.sub("", t)
        prose_nocode = re.sub(r"`[^`\n]*`(?!_)", "", prose) if not p.endswith((".rst", ".txt")) else prose
        for x in set(RX_MD.findall(prose_nocode) + RX_MDREF.findall(prose_nocode) + RX_HREF.findall(prose_nocode) + (RX_RSTLINK.findall(prose) if p.endswith((".rst", ".txt")) else [])):
            hit, local, sure = rs.link(p, x)
            if hit:
                (inbound[hit].add(p) if hit in out else out[p]["names"].add(hit))
            elif local and sure:
                out[p]["broken"].append(x)
        for x in set(RX_WIKI.findall(prose_nocode)):
            h = rs.wiki(x)
            if h: inbound[h].add(p)
        if p.endswith((".rst", ".txt")):
            for x in set(RX_RSTDOC.findall(prose)):
                hit = rs.exact(norm(os.path.join(str(PurePosixPath(p).parent), x))) if not x.startswith("/") else (rs.suffix(x.strip("/")) or rs.exact(x.strip("/")))
                if hit: inbound[hit].add(p)
            for x in set(RX_RSTREF.findall(prose)):
                if x.lower() in labels: inbound[labels[x.lower()]].add(p)
        for x in set(RX_PATH.findall(t)):       # files the doc talks about, code blocks included
            if PurePosixPath(x).suffix.lower() in CODE_EXT:
                c = norm(x.lstrip("./"))
                hit = c if c in rs.all else rs.suffix(c)
                if hit and hit not in out: out[p]["names"].add(hit)
    for p, s in inbound.items():
        if p in out: out[p]["refs"] = len(s - {p})
    return out


# ---------- history ----------
def have_git():
    try: return subprocess.run(["git", "--version"], capture_output=True).returncode == 0
    except OSError: return False


def git(root, *a, **k):
    return subprocess.run(["git", "-C", str(root), *a], capture_output=True, text=True, errors="replace", **k)


def history(root):
    """[(time, subject, [paths])] oldest first, merges excluded."""
    r = git(root, "-c", "core.quotepath=off", "log", "--no-renames", "--no-merges", "--name-only", "--relative", "--format=%x01%ct%x02%s")
    out = []
    for c in r.stdout.split("\x01")[1:]:
        h, _, b = c.partition("\n"); t, _, s = h.partition("\x02")
        out.append((int(t), s, [x for x in b.split("\n") if x]))
    return sorted(out, key=lambda x: x[0])


def touch_index(hist, until=None):
    d = defaultdict(list)
    for t, _, ps in hist:
        if until and t > until: break
        for p in ps: d[p].append(t)
    return d


def drift(names, touched, since):
    """How many named files changed after the doc did, and how many changes."""
    n = [len(touched.get(x, ())) - bisect.bisect_right(touched.get(x, ()), since) for x in names]
    return sum(1 for x in n if x), sum(n)

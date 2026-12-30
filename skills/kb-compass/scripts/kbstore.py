"""Scores pages and keeps the searchable index. Used by kbmap.py and kb.py."""
import bisect, json, re, sqlite3, sys, time
from collections import Counter, defaultdict
from pathlib import Path
from kbdocs import DAY, DEFAULT, STATE, clean

# ---------- scoring (see references/evidence.md before changing) ----------
def pct(v):
    s = sorted(v); n = len(s)
    return [(bisect.bisect_left(s, x) + bisect.bisect_right(s, x)) / 2 / n for x in v]


def score(pages, cfg):
    """Adds likelihood, reach, priority, overdue, group, reasons. Percentiles are taken within each source,
    so a busy wiki does not drown a small repo."""
    by = defaultdict(list)
    for p in pages: by[p["source"]].append(p)
    now = time.time()
    for g in by.values():
        cols = {}
        for k in ("words", "edits", "edits_year", "reads", "refs"):
            v = [p[k] for p in g]
            if any(x is not None for x in v) and (k in ("words", "refs") or len(set(v)) > 1):
                cols[k] = pct([x if x is not None else 0 for x in v])
        like = [cols[k] for k in ("words", "edits", "edits_year") if k in cols]
        reach = [cols[k] for k in ("reads", "refs") if k in cols]
        cut = {k: 1 - cfg[f"high_{k}_top_pct"] / 100 for k in ("reads", "refs")}
        for i, p in enumerate(g):
            p["likelihood"] = sum(c[i] for c in like) / len(like) if like else .5
            p["reach"] = sum(c[i] for c in reach) / len(reach) if reach else 0
            p["priority"] = p["likelihood"] * (.5 + .5 * p["reach"])
            checked = max(p["reviewed"] or 0, p["updated"] or 0)
            p["days_since_check"] = int((now - checked) / DAY) if checked else None
            p["overdue"] = p["days_since_check"] is None or p["days_since_check"] > p["cycle"]
            if p["reviewed"] and p["reviewed"] >= (p["updated"] or 0):      # a person confirmed this version
                p["priority"] *= min(1, (now - p["reviewed"]) / DAY / p["cycle"])
            if p["broken"]: p["priority"] = max(p["priority"], .5 + p["priority"] / 2)   # proven, not predicted
            hi = {k: k in cols and bool(p[k]) and cols[k][i] >= cut[k] for k in ("reads", "refs")}
            if "reads" not in cols: hi["reads"] = hi["refs"]
            p["group"] = group(hi["reads"], hi["refs"], p["overdue"], p["keep"], "reads" in cols)
            r = []
            if p["broken"]: r.append(f"{len(p['broken'])} broken link(s)")
            if p["overdue"]: r.append("no check on record" if p["days_since_check"] is None else f"past its {p['cycle']}-day review date")
            if p["changed_files"]: r.append(f"{p['changed_files']} file(s) it mentions changed since")
            if p["likelihood"] > .8: r.append("long or often-edited page")
            if p["reach"] > .8: r.append("widely used")
            p["reasons"] = r
    return pages


def group(reads, refs, old, keep, have_reads):
    if not reads and not refs:
        return ("Rare but critical" if keep else "Archive candidate") if old else "New or quiet"
    if not have_reads: return "Relied on, due" if old else "Relied on, current"
    if reads and refs: return "Core, due" if old else "Core, current"
    if reads: return "Popular but isolated, due" if old else "Popular but isolated, current"
    return "Niche reference, due" if old else "Niche reference, current"


# ---------- store ----------
COLS = ["id", "source", "path", "title", "url", "words", "edits", "edits_year", "reads", "refs", "updated", "reviewed", "cycle", "keep",
        "broken", "changed_files", "reads_from", "likelihood", "reach", "priority", "days_since_check", "overdue", "grp", "reasons"]


class Store:
    def __init__(self, path, create=False):
        self.path = Path(path); self.dir = self.path.parent
        if not create and not self.path.exists():
            sys.exit(f"No index at {self.path}. Run `kbmap.py scan <folder>` or `import <csv>` first.")
        self.dir.mkdir(parents=True, exist_ok=True)
        ig = self.dir / ".gitignore"
        if self.dir.name == STATE and not ig.exists(): ig.write_text("kb.db*\nusage.jsonl\nreport.html\n")
        self.db = sqlite3.connect(self.path); self.db.row_factory = sqlite3.Row
        self.db.execute(f"create table if not exists pages({','.join(c + (' primary key' if c == 'id' else '') for c in COLS)})")
        try:
            self.db.execute("create virtual table if not exists sections using fts5(id unindexed, title, heading, body, line unindexed, tokenize='porter unicode61')")
        except sqlite3.OperationalError:
            sys.exit("This Python's SQLite has no FTS5 full-text search. Use a python.org or system Python 3.9+.")

    def config(self):
        c = json.loads(json.dumps(DEFAULT)); f = self.dir / "config.json"
        if f.exists():
            try: u = json.loads(f.read_text())
            except ValueError as e: sys.exit(f"{f} is not valid JSON: {e}")
            c["cycles"] = {**u.pop("cycles", {}), **c["cycles"]}      # yours are matched first
            c.update(u)
        return c

    def log(self, name, row):
        with open(self.dir / name, "a", encoding="utf8") as f: f.write(json.dumps(row) + "\n")

    def read_log(self, name):
        f = self.dir / name; out = []
        if f.exists():
            for l in f.read_text(encoding="utf8").splitlines():
                try: out.append(json.loads(l))
                except ValueError: pass
        return out

    def pages(self):
        out = []
        for r in self.db.execute("select * from pages"):
            d = dict(r); d["group"] = d.pop("grp")
            for k in ("broken", "reasons"): d[k] = json.loads(d[k])
            out.append(d)
        return out

    def rescore(self, extra=()):
        """Re-read reviews and usage, then rank everything again."""
        rev = {}; use = Counter()
        for r in self.read_log("reviews.jsonl"): rev[r["id"]] = max(rev.get(r["id"], 0), r["time"])
        cut = time.time() - 90 * DAY
        for u in self.read_log("usage.jsonl"):
            if u["time"] > cut: use[u["id"]] += 1
        ps = self.pages() + list(extra)
        n = Counter(i.split(":", 1)[0] for i in use.elements())      # logged use counts as reads once there is enough of it
        logged = {x for x, c in n.items() if c >= 50 and not self.has_reads(x)}
        for p in ps:
            p["reviewed"] = max(p["reviewed"] or 0, rev.get(p["id"], 0)) or None
            if p["source"] in logged:
                p["reads"] = use.get(p["id"], 0)
        score(ps, self.config())
        for p in ps:
            row = {**p, "grp": p["group"], "broken": json.dumps(p["broken"]), "reasons": json.dumps(p["reasons"])}
            self.db.execute(f"insert or replace into pages({','.join(COLS)}) values({','.join('?' * len(COLS))})", [row.get(c) for c in COLS])
        self.db.commit()
        return ps

    def has_reads(self, source):
        return self.db.execute("select 1 from pages where source=? and reads_from='import' limit 1", (source,)).fetchone() is not None

    def replace(self, source, pages, texts):
        self.db.execute("delete from sections where id in (select id from pages where source=?)", (source,))
        self.db.execute("delete from pages where source=?", (source,))
        for p in pages:
            for h, line, body in split(texts.get(p["path"], "")):
                self.db.execute("insert into sections values(?,?,?,?,?)", (p["id"], p["title"], h, body, line))
        return self.rescore(pages)

    def get(self, ref):
        r = self.db.execute("select id from pages where id=? or path=?", (ref, ref)).fetchall() or \
            self.db.execute("select id from pages where path like ? escape '\\'", ("%/" + ref.replace("\\", "/").replace("%", "\\%").replace("_", "\\_"),)).fetchall()
        if len(r) != 1: sys.exit(f"{'No page matches' if not r else str(len(r)) + ' pages match'} '{ref}'." + ("" if not r else " Use one of: " + ", ".join(x[0] for x in r[:8])))
        return next(p for p in self.pages() if p["id"] == r[0][0])


def split(text, size=6000):
    """Sections by heading, with line numbers, so answers can cite the exact place."""
    out = []; head = ""; buf = []; start = 1; fence = False
    m = re.match(r"---\n.*?\n---[ \t]*(?:\n|$)", text, re.S)       # hide front matter, keep line numbers true
    if m: text = "\n" * m.group(0).count("\n") + text[m.end():]
    lines = text.splitlines()
    def flush():
        b = "\n".join(buf).strip()
        for i in range(0, len(b), size): out.append((head, start, b[i:i + size]))
    for n, l in enumerate(lines, 1):
        if l.lstrip().startswith(("```", "~~~")): fence = not fence
        m = None if fence else re.match(r"#{1,6}\s+(.+)", l)
        und = not fence and n < len(lines) and l.strip() and re.fullmatch(r"([=\-~^\"'*+#])\1{2,}\s*", lines[n]) and len(lines[n].strip()) >= len(l.strip()) - 1 and not l.startswith(("|", "-"))
        if m or und:
            flush(); buf = []; head = clean(m.group(1) if m else l); start = n
        else: buf.append(l)
    flush()
    return out or [("", 1, text[:size])]

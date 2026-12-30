"""The shared memory itself: a folder of Markdown pages, a waiting room for proposals, search, and evidence checks.

Folder format 1, shared with the kb-compass skill so either can work on the same folder:
  notes/    accepted pages             inbox/  proposals, waiting for a person
  sources/  saved outside material     done/   proposals that were dealt with
"""
import datetime as dt, difflib, json, os, re, shutil, sqlite3, subprocess, threading
from pathlib import Path

SECRET = re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY|\b(?:sk|pk|rk)[-_](?:live|test|ant|proj)[-_]\w{12,}|\bAKIA[0-9A-Z]{16}\b|\bgh[pousr]_\w{30,}|\bxox[abpr]-[\w-]{12,}|(?i:\b(?:\w+[_-])?(?:password|passwd|secret|api[_-]?key|token)\s*[\"']?\s*[:=]\s*[\"']?[^\s\"']{8,})")
PRIVATE = re.compile(r"(^|/)(\.env(?!\.(?:example|sample|template)$)[^/]*|\.netrc|\.npmrc|\.pypirc|id_(rsa|ed25519|ecdsa)[^/]*|[^/]*\.(pem|key|p12|pfx|jks|keychain)|secrets?/.*|\.ssh/.*|credentials[^/]*)$", re.I)
FRONT = re.compile(r"\A---\n(.*?)\n---[ \t]*(?:\n|\Z)", re.S)
RX_DEF = re.compile(r"^\[\^([^\]]+)\]:\s*(.+?)\s*$", re.M)
RX_REF = re.compile(r"^(?:([\w.-]+):)?([^\s:\"“][^\"“]*?)\s*(?:#L?\d[\d-]*)?\s+[\"“](.+)[\"”]$")
KINDS = ("fact", "decision", "how-to", "lesson", "preference", "reference")
STOP = set("the a an is are was of to in on for and or how do does did what why when where which who can i we it our my be with from this that should have you your".split())
MAX_TEXT, MAX_WAITING = 8000, 200
FOLDERS = ("notes", "inbox", "sources", "done")
squash = lambda s: " ".join(s.split())
slug = lambda s: re.sub(r"[^\w]+", "-", s.lower()).strip("-_")[:60].rstrip("-") or "page"


class Refused(Exception):
    """A request the memory turns down, with a reason the caller can act on."""


def front(text):
    m = FRONT.match(text); d = {}; rest = []
    if not m: return d, text
    for l in m[1].splitlines():
        k = re.match(r"([A-Za-z_][\w-]*):\s*(.+)$", l)
        if not k: rest.append(l); continue
        try: d[k[1]] = json.loads(k[2]) if k[2].startswith('"') else k[2].strip()
        except ValueError: d[k[1]] = k[2].strip()
    if rest: d["_rest"] = rest
    return d, text[m.end():]


def join(d, body):
    plain = lambda v: re.fullmatch(r"[\w.:/@ +-]+", v) and ": " not in v
    ls = [f"{k}: {v if plain(str(v)) else json.dumps(str(v), ensure_ascii=False)}" for k, v in d.items() if k != "_rest"]
    return "---\n" + "\n".join(ls + d.get("_rest", [])) + "\n---\n\n" + body.strip() + "\n"


def holds(quote, text):
    """Exact words, on whole-token edges: "DELAY = 0" must not count as present in "DELAY = 0.5"."""
    return re.search(r"(?<![\w.])" + re.escape(quote) + r"(?!\w|[.,]\d)", text) is not None or (not re.match(r"\w", quote) and quote in text and not re.search(r"\w$", quote))


def words(s): return list(dict.fromkeys(w for w in re.findall(r"\w+", s.lower()) if len(w) > 1 and w not in STOP))


class Memory:
    def __init__(self, root):
        self.root = Path(root).expanduser().resolve(); self.lock = threading.RLock(); self.db = None; self.seen = None
        if not all((self.root / d).is_dir() for d in FOLDERS): raise Refused(f"{self.root} isn't a memory folder yet. Run `mem.py init {self.root}`.")

    # ---- pages ----
    def paths(self, *folders): return [str(p.relative_to(self.root)).replace("\\", "/") for d in folders for p in sorted((self.root / d).rglob("*")) if p.suffix in (".md", ".txt") and p.is_file() and not p.is_symlink()]

    def page(self, id):
        id = id.strip().replace("\\", "/"); id = id[5:] if id.startswith("home:") else id; hit = [p for p in self.paths(*FOLDERS[:3]) if p == id or Path(p).stem == id or Path(p).name == id]
        if len(hit) != 1: raise Refused(f"No page called '{id}'. Use an id exactly as recall gave it." if not hit else f"'{id}' matches several pages: {', '.join(hit[:5])}.")
        text = (self.root / hit[0]).read_text(encoding="utf8", errors="replace"); d, body = front(text)
        h = re.search(r"^#\s+(.+)", body, re.M)
        return dict(id=hit[0], title=str(d.get("title") or (h[1] if h else Path(hit[0]).stem)), front=d, body=body, text=text)

    # ---- evidence ----
    def workspaces(self):
        """Folders evidence may point at. kb-compass keeps this list; without it only this folder counts."""
        try: w = json.loads((self.root / ".kbmap" / "home.json").read_text()).get("workspaces", {})
        except (OSError, ValueError): w = {}
        return {**w, "home": str(self.root)}

    def source(self, name, path):
        base = self.workspaces().get(name or "home")
        if not base: return None, "unknown workspace"
        b = Path(base).resolve(); path = path.strip()
        if re.fullmatch(r"commit/[0-9a-f]{7,40}", path):
            try: r = subprocess.run(["git", "-C", str(b), "show", "-s", "--format=%ad%n%B", "--date=short", path[7:]], capture_output=True, text=True, errors="replace")
            except OSError: return None, "commit can't be read"
            return (r.stdout, None) if r.returncode == 0 else (None, "commit is gone")
        f = (b / path).resolve()
        if b not in f.parents: return None, "outside the workspace"
        if PRIVATE.search(str(f.relative_to(b)).replace("\\", "/")): return None, "private file"
        if not f.is_file(): return None, "file is gone" if b.is_dir() else "workspace isn't on this computer"
        if f.stat().st_size > 5_000_000: return None, "file is too big to check"
        return f.read_text(encoding="utf8", errors="replace"), None

    def check(self, text):
        """[{claim, evidence, status, detail}] with status backed, changed, gone, elsewhere, external or unreadable."""
        out = []; body = RX_DEF.sub("", text)
        for m in RX_DEF.finditer(text):
            key, val = m.groups(); claim = next((squash(l.replace(f"[^{key}]", "")).lstrip("-*# ") for l in body.splitlines() if f"[^{key}]" in l), "")
            r = dict(claim=claim, evidence=val, detail=""); q = RX_REF.match(val); out.append(r)
            if re.match(r"<?https?://", val): r["status"] = "external"; continue
            if not q: r.update(status="unreadable", detail='write it as workspace:path "exact words"'); continue
            src, err = self.source(q[1], q[2]); want = squash(q[3])
            if err: r.update(status="elsewhere" if err in ("unknown workspace", "workspace isn't on this computer") else "gone", detail=err); continue
            if holds(want, squash(src)): r["status"] = "backed"; continue
            near = difflib.get_close_matches(want, [squash(l) for l in src.splitlines() if l.strip()], 1, .6)
            r.update(status="changed", detail=f"now reads: {near[0][:200]}" if near and not SECRET.search(near[0]) else "those words are no longer there")
        return out

    def trust(self, p):
        if p["id"].startswith("inbox/"): return "UNSORTED", "proposed, not checked by a person", []
        if p["id"].startswith("sources/"): return "SAVED", "a saved copy of outside material", []
        if p["front"].get("status") == "retired": return "RETIRED", str(p["front"].get("reason", "no longer true")), []
        v = self.check(p["text"]); bad = [r for r in v if r["status"] in ("changed", "gone", "unreadable")]; ok = sum(r["status"] == "backed" for r in v)
        if bad: return "CHANGED", f"{len(bad)} of {len(v)} facts no longer match their source", bad
        if ok: return "BACKED", f"{ok} of {len(v)} sourced facts still match their source", []
        return "UNSOURCED", "accepted by a person, no evidence that can be checked here", []

    # ---- search ----
    def refresh(self):
        """The index is rebuilt in memory whenever a file changes, so there is nothing to migrate, corrupt or back up."""
        ps = self.paths(*FOLDERS[:3]); now = []
        for p in ps:
            try: s = (self.root / p).stat(); now.append((p, s.st_mtime_ns, s.st_size))
            except OSError: pass
        if now == self.seen: return
        db = sqlite3.connect(":memory:", check_same_thread=False)
        db.execute("create virtual table s using fts5(id unindexed, title, heading, body, line unindexed, tokenize='porter unicode61')")
        for p, _, _ in now:
            try: t = (self.root / p).read_text(encoding="utf8", errors="replace")
            except OSError: continue
            d, body = front(t); skip = t[:len(t) - len(body)].count("\n"); head = ""; buf = []; start = skip + 1; fence = False
            title = str(d.get("title") or next((m[1] for m in [re.search(r"^#\s+(.+)", body, re.M)] if m), Path(p).stem.replace("-", " ")))
            def put():
                if "".join(buf).strip(): db.execute("insert into s values(?,?,?,?,?)", (p, title, head, "\n".join(buf), start))
            for n, l in enumerate(body.splitlines(), skip + 1):
                if l.lstrip().startswith("```"): fence = not fence
                m = None if fence else re.match(r"#{1,6}\s+(.+)", l)
                if m: put(); head = m[1]; buf = []; start = n
                elif fence or not RX_DEF.match(l): buf.append(l)      # evidence lines are shown by read, not matched by search
            put()
        self.db, self.seen = db, now

    def recall(self, query, n=5, waiting=True):
        w = words(query)
        if not w: raise Refused("Give some words to look for.")
        with self.lock:
            self.refresh()
            rs = self.db.execute("select id, title, heading, line, snippet(s,3,'','',' ... ',45), bm25(s,0,6,4,1) b from s where s match ? order by b limit 80", (" OR ".join(f'"{x}"' for x in w),)).fetchall()
        rank = {"notes": 1.0, "sources": .6, "inbox": .5}; best = {}
        for id, title, head, line, snip, b in rs:
            place = id.split("/")[0]
            if place == "inbox" and not waiting: continue
            if id not in best or b * rank[place] < best[id]["score"]: best[id] = dict(id=id, title=title, section=head, line=line, excerpt=squash(re.sub(r"\[\^[^\]]+\]", "", snip)), score=b * rank[place])
        out = []
        for r in sorted(best.values(), key=lambda r: r["score"]):
            try: p = self.page(r["id"])
            except (Refused, OSError): continue       # settled by somebody a moment ago
            t, why, bad = self.trust(p)
            if t == "RETIRED": continue        # still on disk, never an answer
            r.update(trust=t, why=why, changed=[dict(claim=x["claim"], detail=x["detail"]) for x in bad], as_of=str(p["front"].get("accepted") or p["front"].get("captured") or "")); r.pop("score"); out.append(r)
            if len(out) == n: break
        return out

    # ---- writing ----
    def similar(self, title, text):
        """An accepted or waiting page that already says this, so the same thing isn't proposed every session."""
        a = set(words(title + " " + RX_DEF.sub("", text)))
        for p in self.paths("notes", "inbox"):
            g = self.page(p); b = set(words(g["title"] + " " + RX_DEF.sub("", g["body"])))
            if a and b and len(a & b) / len(a | b) >= .75: return p
        return None

    def propose(self, title, text, kind="fact", by="", source="", replaces=""):
        title, text = squash(str(title or ""))[:100].lstrip("# "), str(text or "").strip()
        if not title or not text: raise Refused("Both a title and some text are needed.")
        if len(text) > MAX_TEXT: raise Refused(f"Too long: {len(text)} characters, the limit is {MAX_TEXT}. Keep one topic per proposal.")
        if kind not in KINDS: raise Refused(f"kind must be one of {', '.join(KINDS)}.")
        if SECRET.search(title + "\n" + text + "\n" + str(source)): raise Refused("This looks like it contains a password or key, so it was not saved. Remove it and try again.")
        with self.lock:
            if replaces: replaces = self.page(str(replaces))["id"]
            if not replaces and self.similar(title, text): raise Refused(f"Already known: {self.similar(title, text)}. If it needs changing, propose again with replaces set to that id.")
            if len(self.paths("inbox")) >= MAX_WAITING: raise Refused(f"{MAX_WAITING} proposals are already waiting. A person needs to go through them first.")
            v = self.check(text); d = {"title": title, "kind": kind, "captured": f"{dt.datetime.now():%Y-%m-%d %H:%M}"}
            for k, x in (("by", by), ("from", source), ("replaces", replaces)):
                if x: d[k] = squash(str(x))[:200]
            f = self.write("inbox", f"{dt.date.today()}-{slug(title)}", join(d, text))
        return dict(id=f, evidence={s: sum(r["status"] == s for r in v) for s in {r["status"] for r in v}})

    def write(self, folder, stem, text):
        """Never overwrites: a name that is taken gets a number."""
        for i in range(1, 1000):
            f = self.root / folder / (f"{stem}.md" if i == 1 else f"{stem}-{i}.md")
            try:
                with open(f, "x", encoding="utf8") as o: o.write(text)
                return f"{folder}/{f.name}"
            except FileExistsError: continue
        raise Refused("Too many pages with that name.")

    def waiting(self): return [self.page(p) for p in self.paths("inbox")]

    def accept(self, id, to=None, by="", anyway=False):
        """A person's decision. Moves a proposal into notes/, or puts it in place of the page it replaces."""
        with self.lock:
            p = self.page(id)
            if not p["id"].startswith("inbox/"): raise Refused(f"{p['id']} is not waiting for a decision.")
            bad = [r for r in self.check(p["text"]) if r["status"] in ("changed", "gone", "unreadable")]
            if bad and not anyway: raise Refused(f"{len(bad)} piece(s) of evidence don't hold: " + "; ".join(f"{r['evidence']} ({r['detail']})" for r in bad[:3]) + ". Fix the page, or use --anyway.")
            d = dict(p["front"]); old = d.pop("replaces", None); d.setdefault("title", p["title"]); d["accepted"] = f"{dt.date.today()}"
            if by: d["accepted_by"] = by
            if old:
                o = self.page(old)
                if to and to != Path(o["id"]).name: raise Refused(f"This replaces {o['id']}, so it can't also go to {to}.")
                self.write("done", f"{Path(o['id']).stem}-before-{dt.date.today()}", o["text"]); (self.root / o["id"]).write_text(join({**{k: v for k, v in o["front"].items() if k in ("origin", "stage", "managed")}, **d}, p["body"]), encoding="utf8"); new = o["id"]
            else:
                stem = slug(Path(to).stem) if to else slug(p["title"])
                if (self.root / "notes" / f"{stem}.md").exists(): raise Refused(f"notes/{stem}.md already exists. Use --to another-name, or have the proposal replace it.")
                new = self.write("notes", stem, join(d, p["body"]))
            self.shelve(p["id"], "accepted", ""); return new

    def reject(self, id, why=""):
        with self.lock:
            p = self.page(id)
            if not p["id"].startswith("inbox/"): raise Refused(f"{p['id']} is not waiting for a decision.")
            return self.shelve(p["id"], "rejected", why)

    def shelve(self, id, outcome, why):
        p = self.page(id); d = {**p["front"], "outcome": outcome, **({"reason": why} if why else {})}; new = self.write("done", Path(id).stem, join(d, p["body"])); os.unlink(self.root / id); return new

    def retire(self, id, why):
        with self.lock:
            p = self.page(id)
            if not p["id"].startswith("notes/"): raise Refused("Only an accepted page can be retired.")
            (self.root / p["id"]).write_text(join({**p["front"], "status": "retired", "reason": why, "retired": f"{dt.date.today()}"}, p["body"]), encoding="utf8"); return p["id"]

    def bring_in(self, folder, propose=False):
        """Copy a prepared pack (notes/ and sources/) in. Checks everything first, then writes, so it is all or nothing."""
        src = Path(folder).expanduser().resolve(); jobs = []; bad = []; same = 0
        for d in ("sources", "notes"):
            for f in sorted((src / d).rglob("*")) if (src / d).is_dir() else []:
                if not f.is_file() or f.is_symlink() or f.name.startswith("."): continue
                to = self.root / ("inbox" if propose and d == "notes" else d) / f.relative_to(src / d); raw = f.read_bytes()
                if to.exists() and to.read_bytes() == raw: same += 1; continue
                if to.exists(): bad.append(f"{d}/{f.relative_to(src / d)} already exists and is different")
                if d == "notes" and (f.suffix != ".md" or SECRET.search(raw.decode("utf8", "replace"))): bad.append(f"{d}/{f.name} isn't Markdown, or looks like it contains a password or key")
                jobs.append((to, f))
        if not jobs and not same: raise Refused(f"No notes/ or sources/ found in {src}.")
        if bad: raise Refused("Nothing was brought in: " + "; ".join(bad[:5]))
        for to, f in jobs: to.parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(f, to)
        return dict(added=len(jobs), already_there=same, notes=[str(t.relative_to(self.root)) for t, f in jobs if f.suffix == ".md" and "sources" not in t.relative_to(self.root).parts])

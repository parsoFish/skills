#!/usr/bin/env python3
"""kb: a personal knowledge base that sits on top of the folders you already have.

Linked workspaces are read where they are and never changed. Everything kb writes goes in one home folder.
Python 3.9+, no dependencies, no network.
"""
import argparse, contextlib, datetime as dt, difflib, html, io, json, os, re, shutil, sys, time
from pathlib import Path
sys.dont_write_bytecode = True      # leave no __pycache__ in the installed skill
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kbmap as K
import kbmove as V
import kbinputs as I
from kbdocs import DEFAULT
from kbinputs import SECRET

POINTER = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config") / "kb-compass" / "home"
PASS = {"queue", "review", "used", "stats", "report"}
README = """# Knowledge home

- `inbox/` quick captures, not sorted yet. Searchable straight away.
- `notes/` what you know, one topic per page.
- `sources/` saved copies of outside material. Don't edit these.
- `done/` captures that have been worked into notes.

Facts can point at their evidence with a footnote, which is checked every time the note is found:

    The limiter allows 60 requests a minute.[^1]

    [^1]: myproject:src/limiter.py "LIMIT = 60"
"""
RX_DEF = re.compile(r"^\[\^([^\]]+)\]:\s*(.+?)\s*$", re.M)
RX_REF = re.compile(r"^(?:([\w.-]+):)?([^\s:\"“][^\"“]*?)\s*(?:#L?\d[\d-]*)?\s+[\"“](.+)[\"”]$")
squash = lambda s: " ".join(s.split())


def holds(quote, text):
    """Exact words, on whole-token edges: "DELAY = 0" must not count as present in "DELAY = 0.5"."""
    return re.search(r"(?<![\w.])" + re.escape(quote) + r"(?!\w|[.,]\d)", text) is not None or (not re.match(r"\w", quote) and quote in text and not re.search(r"\w$", quote))


class Home:
    def __init__(self, path):
        self.root = Path(path).expanduser().resolve(); self.cfg = self.root / ".kbmap" / "home.json"
        if not self.cfg.exists(): sys.exit(f"{self.root} isn't a knowledge home yet. Run `kb.py init <folder>`.")
        self.data = json.loads(self.cfg.read_text()); self.db = self.root / ".kbmap" / "kb.db"

    def save(self): self.cfg.write_text(json.dumps(self.data, indent=1))
    @property
    def links(self): return self.data["workspaces"]

    def folders(self): return {"home": str(self.root), **self.links}

    def stamp(self, folder):
        """Cheap fingerprint, so unchanged workspaces are not read again."""
        n = 0; m = 0; h = 0
        for d, ds, fs in os.walk(folder):
            ds[:] = [x for x in ds if x not in K.SKIP and not x.startswith(".")]
            for f in fs:
                if os.path.splitext(f)[1].lower() in K.DOC_EXT:
                    try: s = os.stat(os.path.join(d, f))
                    except OSError: continue
                    n += 1; m = max(m, s.st_mtime_ns); h = (h * 31 + s.st_size + hash_name(os.path.join(d, f))) % (1 << 61)
        head = K.git(folder, "rev-parse", "HEAD").stdout.strip() if K.have_git() else ""
        return f"{n}:{m}:{h}:{head}"

    def sync(self, force=False):
        out = {}; seen = self.data.setdefault("stamps", {})
        for name, folder in self.folders().items():
            if not Path(folder).is_dir(): out[name] = "missing"; continue
            s = self.stamp(folder)
            if not force and self.db.exists() and seen.get(name) == s: continue
            a = argparse.Namespace(db=self.db, folder=folder, source=name, reads=None, json=True); b = io.StringIO()
            try:
                with contextlib.redirect_stdout(b): K.cmd_scan(a)
                r = json.loads(b.getvalue()); out[name] = f"{r['pages']} pages"
                shallow = [x for x in r["notes"] if "shallow" in x]
                if shallow: out[name] += " (shallow clone: ranking unreliable)"
            except SystemExit as e: out[name] = f"skipped: {e}"; self.purge(name)
            seen[name] = s
        self.sync_inputs(out, force)
        if out: self.save()
        return out

    def inputs(self, name): return ["feeds"] if name == "home" else self.data.get("inputs", {}).get(name, [])

    def sync_inputs(self, out, force=False):
        """Sources other than documents, only for the modules switched on for that workspace."""
        seen = self.data.setdefault("input_stamps", {})
        for name, folder in self.folders().items():
            on = self.inputs(name)
            if not Path(folder).is_dir() or (name == "home" and not (self.root / "feeds").is_dir()): continue
            if not on and name not in seen: continue
            s = I.stamp(folder, on)
            if not force and seen.get(name) == s: continue
            n, bad = I.Entries(self.db).load(name, folder, on, feeds=name == "home"); seen[name] = s
            t = ", ".join(f"{v} {k}" for k, v in n.items()) + (f" ({len(bad)} file(s) could not be read: {', '.join(bad[:3])})" if bad else "")
            if t: out[name] = f"{out[name]}; {t}" if name in out else t

    def purge(self, name):
        st = K.Store(self.db, True)
        st.db.execute("delete from sections where id in (select id from pages where source=?)", (name,)); st.db.execute("delete from pages where source=?", (name,)); st.db.commit(); I.Entries(self.db).purge(name)

    # ---- evidence ----
    def source_text(self, name, path, cache={}):
        base = self.folders().get(name or "home")
        if not base: return None, "unknown workspace"
        b = Path(base).resolve(); f = (b / path.strip()).resolve()
        if re.fullmatch(r"commit/[0-9a-f]{7,40}", path.strip()):
            r = K.git(base, "show", "-s", "--format=%ad%n%B", "--date=short", path.strip()[7:]); return (r.stdout, None) if r.returncode == 0 else (None, "commit is gone")
        if f != b and b not in f.parents: return None, "outside the workspace"
        if not f.is_file(): return None, "file is gone" if b.is_dir() else "workspace folder is missing"
        k = (str(f), f.stat().st_mtime_ns)
        if k not in cache: cache[k] = I.text_of(f)
        return cache[k], None

    def moved(self, name, path, quote):
        """Files get renamed more often than facts change, so look for the same words elsewhere."""
        base = self.folders().get(name or "home")
        if len(squash(quote)) < 12 or not K.have_git(): return None
        o = K.git(base, "grep", "-I", "-l", "-F", "--untracked", "-e", quote).stdout.splitlines()
        same = [x for x in o if Path(x).name == Path(path.strip()).name]      # a moved file usually keeps its name
        hit = o if len(o) == 1 else same
        return f"{name or 'home'}:{hit[0]}" if len(hit) == 1 else None

    def verify(self, path):
        text = (self.root / path).read_text(encoding="utf8", errors="replace"); out = []
        body = RX_DEF.sub("", text)
        for m in RX_DEF.finditer(text):
            key, val = m.groups(); claim = next((squash(l.replace(f"[^{key}]", "")).lstrip("-*# ") for l in body.splitlines() if f"[^{key}]" in l), "")
            r = dict(note=path, claim=claim, evidence=val, line=text[:m.start()].count("\n") + 1); q = RX_REF.match(val)
            if re.match(r"<?https?://", val): r.update(status="external")
            elif not q: r.update(status="unreadable", detail='write it as workspace:path "exact words"')
            else:
                src, err = self.source_text(q[1], q[2]); want = squash(q[3])
                if err:
                    at = self.moved(q[1], q[2], q[3]) if err == "file is gone" else None
                    r.update(status="moved", detail=f"file is gone, but the same words are in {at}") if at else r.update(status="gone", detail=err)
                elif holds(want, squash(src)): r.update(status="backed")
                else:
                    best = difflib.get_close_matches(want, [squash(l) for l in src.splitlines() if l.strip()], 1, .6)
                    r.update(status="changed", detail=f"now reads: {best[0][:200]}" if best else "those words are no longer there")
            out.append(r)
        return out

    def notes(self): return sorted(str(p.relative_to(self.root)).replace("\\", "/") for p in (self.root / "notes").rglob("*.md"))
    def inbox(self): return sorted(str(p.relative_to(self.root)).replace("\\", "/") for p in (self.root / "inbox").glob("*.md"))
    def broken(self): return [r for n in self.notes() for r in self.verify(n) if r["status"] in ("changed", "gone", "unreadable")]


def hash_name(s):
    h = 0
    for c in s: h = (h * 131 + ord(c)) % 1000003
    return h


def slug(s): return re.sub(r"[^\w]+", "-", s.lower()).strip("-_")[:60].rstrip("-") or "note"


def home(a):
    p = a.home or os.environ.get("KB_HOME") or (POINTER.read_text().strip() if POINTER.exists() else None)
    if not p: sys.exit("No knowledge home yet. Run `kb.py init ~/knowledge`.")
    return Home(p)


def show(a, d, lines):
    print(json.dumps(d, indent=1) if a.json else "\n".join(lines))


def cmd_init(a):
    r = Path(a.folder).expanduser().resolve()
    for d in ("inbox", "notes", "sources", "done", ".kbmap"): (r / d).mkdir(parents=True, exist_ok=True)
    if not (r / "README.md").exists(): (r / "README.md").write_text(README)
    c = r / ".kbmap" / "config.json"
    if not c.exists(): c.write_text(json.dumps({"cycles": {"sources/*": 3650, "inbox/*": 3650}, "exclude": DEFAULT["exclude"] + ["done/*"]}, indent=1))
    h = r / ".kbmap" / "home.json"
    if not h.exists(): h.write_text(json.dumps({"workspaces": {}, "stamps": {}}, indent=1))
    if not a.no_default: POINTER.parent.mkdir(parents=True, exist_ok=True); POINTER.write_text(str(r))
    if K.have_git() and K.git(r, "rev-parse", "--is-inside-work-tree").returncode: K.git(r, "init", "-q")
    gi = r / ".kbmap" / ".gitignore"; gi.write_text("kb.db*\nusage.jsonl\nreport.html\nhome.json\n")
    print(f"Knowledge home ready at {r}" + ("" if a.no_default else f"\nRemembered as your default in {POINTER}") + "\nNext: `discover <folder>` to see workspaces you could link.")


def cmd_discover(a):
    top = Path(a.folder).expanduser().resolve(); found = []
    for d, ds, fs in os.walk(top):
        depth = len(Path(d).relative_to(top).parts); isrepo = ".git" in ds or ".git" in fs
        if isrepo or (depth and any(f in fs for f in ("CLAUDE.md", "AGENTS.md")) or ".obsidian" in ds):
            n = 0; w = 0
            for e, es, gs in os.walk(d):
                es[:] = [x for x in es if x not in K.SKIP and not x.startswith(".")]
                for g in gs:
                    if os.path.splitext(g)[1].lower() in K.DOC_EXT: n += 1; w += os.path.getsize(os.path.join(e, g)) if os.path.exists(os.path.join(e, g)) else 0
            if n: found.append(dict(folder=d, name=slug(Path(d).name), documents=n, kilobytes=w // 1024))
            ds[:] = []; continue
        ds[:] = [x for x in ds if x not in K.SKIP and not x.startswith(".")] if depth < a.depth else []
    found.sort(key=lambda x: -x["kilobytes"])
    show(a, found, [f"{x['documents']:>5} docs {x['kilobytes']:>7} KB  {x['folder']}" for x in found] or ["No repos or workspaces with documents found."])


def cmd_link(a):
    h = home(a)
    if a.name and len(a.folders) > 1: sys.exit("--name works with one folder at a time.")
    for x in a.folders:
        f = Path(x).expanduser().resolve(); n = slug(a.name or f.name)
        if not f.is_dir(): sys.exit(f"{f} is not a folder.")
        if f == h.root or f in h.root.parents: sys.exit(f"{f} contains your knowledge home, so linking it would index the home twice.")
        if n == "home" or (n in h.links and h.links[n] != str(f)): sys.exit(f"The name '{n}' is taken. Choose another with --name.")
        h.links[n] = str(f)
    h.save(); s = h.sync(); show(a, s, [f"{k}: {v}" for k, v in s.items()])


def cmd_unlink(a):
    h = home(a)
    if a.name not in h.links: sys.exit(f"No workspace called '{a.name}'.")
    del h.links[a.name]
    for k in ("stamps", "inputs", "input_stamps"): h.data.get(k, {}).pop(a.name, None)
    h.save(); h.purge(a.name)
    print(f"Unlinked {a.name}. Its files were not touched.")


def cmd_sync(a):
    h = home(a); s = h.sync(a.force); show(a, s, [f"{k}: {v}" for k, v in s.items()] or ["Already up to date."])


def cmd_add(a):
    h = home(a); t = " ".join(a.text) if a.text else sys.stdin.read()
    if not t.strip(): sys.exit("Nothing to capture.")
    if SECRET.search(t) and not a.force: sys.exit("This looks like it contains a password or key, so it wasn't saved. Remove it, or use --force if it's a false alarm.")
    now = dt.datetime.now(); title = squash(a.title or t.strip().splitlines()[0])[:80].lstrip("# "); base = f"{now:%Y-%m-%d}-{slug(title)}"; f = h.root / "inbox" / f"{base}.md"; i = 2
    while f.exists(): f = h.root / "inbox" / f"{base}-{i}.md"; i += 1
    f.write_text(f"---\ntitle: {json.dumps(title, ensure_ascii=False)}\ncaptured: {now:%Y-%m-%d %H:%M}\n" + (f"from: {json.dumps(squash(a.source), ensure_ascii=False)}\n" if a.source else "") + f"---\n\n{t.strip()}\n", encoding="utf8")
    print(f"Captured: {f.relative_to(h.root)}")


def cmd_save(a):
    h = home(a); s = Path(a.file).expanduser(); d = h.root / "sources" / s.name
    if not s.is_file(): sys.exit(f"{s} is not a file.")
    if d.exists():
        if d.read_bytes() == s.read_bytes(): return print(f"Already saved: sources/{d.name}")
        d = d.with_name(f"{d.stem}-{dt.date.today():%Y-%m-%d}{d.suffix}")
        if d.exists(): sys.exit(f"sources/{d.name} already exists. Rename the file first.")
    shutil.copyfile(s, d); print(f"Saved: sources/{d.name}" + ("" if d.suffix.lower() in K.DOC_EXT else "\nThis type isn't searchable. Save a Markdown or text version beside it."))


def cmd_done(a):
    h = home(a)
    for x in a.items:
        f = (h.root / x).resolve() if x.startswith("inbox") else h.root / "inbox" / Path(x).name
        if f.parent != h.root / "inbox" or not f.is_file(): sys.exit(f"{x} isn't in the inbox.")
        d = h.root / "done" / f.name
        if d.exists(): d = d.with_name(f"{d.stem}-{int(time.time())}{d.suffix}")
        shutil.move(str(f), d); print(f"Moved to done/{d.name}")


def cmd_verify(a):
    h = home(a); ns = [n for n in h.notes() if not a.note or n == a.note or n.endswith("/" + a.note)]
    if a.note and not ns: sys.exit(f"No note called {a.note}.")
    rs = [r for n in ns for r in h.verify(n)]; bad = [r for r in rs if r["status"] in ("changed", "gone", "unreadable")]
    show(a, rs if a.all or a.json else bad, [f"{r['status'].upper()}  {r['note']}:{r['line']}\n  Says: {r['claim']}\n  Evidence: {r['evidence']}" + (f"\n  {r['detail']}" if r.get("detail") else "") for r in (rs if a.all else bad)] + [f"{len(rs)} facts with evidence, {len(bad)} need attention."])


def own_first(h, rows, query):
    """Your own notes answer in your terms, so up to two that cover most of the question lead the results."""
    ws = {w for w in re.findall(r"\w{3,}", query.lower())} - set("the and for are was how does what why when where which who can with from this that should have you your".split())
    def covers(r):
        if not r["id"].startswith("home:notes/"): return False
        f = h.root / r["id"][5:]; t = f.read_text(encoding="utf8", errors="replace").lower() if f.exists() else ""
        return sum(w[:max(4, len(w) - 2)] in t for w in ws) >= max(1, len(ws) * .6)
    lead = [r for r in rows if covers(r)][:2]
    return lead + [r for r in rows if r not in lead]


def cmd_find(a):
    h = home(a); h.sync(); b = io.StringIO()
    with contextlib.redirect_stdout(b): K.cmd_find(argparse.Namespace(db=h.db, query=a.query, n=max(20, a.n), source=a.source, json=True))
    rows = own_first(h, [r for r in json.loads(b.getvalue()) if r["id"] != "home:README.md"], " ".join(a.query))[:a.n]
    for r in rows:
        src, p = r["id"].split(":", 1); r["file"] = str(Path(h.folders().get(src, "")) / p)
        if src == "home" and p.startswith("inbox/"): r.update(trust="UNSORTED", why="quick capture, not checked")
        if src == "home" and p.startswith("notes/") and (h.root / p).exists():
            v = h.verify(p); bad = [x for x in v if x["status"] in ("changed", "gone", "unreadable")]; ok = sum(x["status"] in ("backed", "moved") for x in v)
            if bad: r.update(trust="CHANGED", why=f"{len(bad)} of {len(v)} facts no longer match their source", changed=[dict(claim=x["claim"], detail=x.get("detail", "")) for x in bad])
            elif ok: r.update(trust="BACKED", why=f"{ok} of {len(v)} sourced facts still match their source")
            elif r["trust"] != "REVIEWED": r.update(trust="UNSOURCED", why="no checkable evidence recorded")
            V.label(h, p, r)
    rows = V.dedupe(h, rows) + (I.Entries(h.db).find(" ".join(a.query), 3, a.source) if h.data.get("input_stamps") else [])
    for r in rows: r.setdefault("file", str(Path(h.folders().get(r["id"].split(":", 1)[0], "")) / r["id"].split(":", 1)[1]))
    out = []
    for r in rows:
        out += [f"{r['id']}:{r['line']}  [{r['trust']}: {r['why']}]", f"  {r['title']}" + (f" > {r['section']}" if r["section"] else ""), f"  {r['excerpt']}"] + [f"  ! {c['claim']} ({c['detail']})" for c in r.get("changed", [])] + [""]
    show(a, rows, out or ["Nothing matched. This isn't in your knowledge base yet."])


def cmd_show(a):
    """One page or entry as text, for tools that hold an id and not a file path."""
    h = home(a); src, _, p = a.id.partition(":"); t, err = (None, "private file") if I.PRIVATE.search(p) else h.source_text(src, p)
    if src not in h.folders() or err: sys.exit(f"Can't show {a.id}: {err or 'unknown workspace'}.")
    ls = I.mask(t).splitlines(); i = max(0, a.line - 1); cut = ls[i:i + a.lines]
    print("\n".join(cut) + (f"\n[lines {i + 1} to {i + len(cut)} of {len(ls)}]" if len(cut) < len(ls) else ""))


def cmd_inputs(a):
    h = home(a); names = list(h.links) if a.workspace in (None, "all") else [a.workspace]
    if a.workspace not in (None, "all", *h.links): sys.exit(f"No workspace called '{a.workspace}'.")
    pick = lambda s: [x for x in (s or "").split(",") if x]
    odd = [x for x in pick(a.on) + pick(a.off) if x not in I.MODULES or x == "feeds"]
    if odd: sys.exit(f"Unknown module: {', '.join(odd)}. Choose from {', '.join(m for m in I.MODULES if m != 'feeds')}.")
    if (a.on or a.off) and not a.workspace: sys.exit("Say which workspace with --workspace NAME, or --workspace all.")
    if a.on or a.off:
        d = h.data.setdefault("inputs", {})
        for n in names: d[n] = [m for m in I.MODULES if (m in d.get(n, []) or m in pick(a.on)) and m not in pick(a.off)]
        h.save(); r = h.sync(); print("\n".join(f"{k}: {v}" for k, v in r.items()), file=sys.stderr if a.json else sys.stdout)
    d = {n: {m: dict(found=c, on=m in h.inputs(n)) for m, c in I.survey(h.links[n]).items()} for n in names if Path(h.links[n]).is_dir()}
    show(a, d, [x for n, ms in d.items() for x in [n] + ([f"  {'on ' if v['on'] else 'off'}  {m:<14}{v['found']:>6} {'commits' if m == 'history' else 'files'}" for m, v in ms.items()] or ["  documents only"])])


def brief(h):
    h.sync(); st = K.Store(h.db); ps = [p for p in st.rescore() if p["source"] != "home" or p["path"].startswith("notes/")]
    ps.sort(key=lambda p: -p["priority"]); miss = [n for n, f in h.links.items() if not Path(f).is_dir()]
    return dict(changed=h.broken(), inbox=h.inbox(), check=[dict(id=p["id"], title=p["title"], why=", ".join(p["reasons"]) or "long or often edited") for p in ps[:1]],
                missing_workspaces=miss, notes=len(h.notes()), workspaces=len(h.links), pages=st.db.execute("select count(*) from pages").fetchone()[0])


def cmd_brief(a):
    if a.hook:
        try: b = brief(home(a))
        except SystemExit: return       # never get in the way of a session
    else: b = brief(home(a))
    if a.hook:      # one short line for a session start, silent when there is nothing to say
        bits = [f"{len(b['changed'])} saved fact(s) no longer match their source" if b["changed"] else "", f"{len(b['inbox'])} unsorted capture(s)" if len(b["inbox"]) >= 5 else ""]
        bits = [x for x in bits if x]
        return print(f"Personal knowledge base: {b['pages']} pages across {b['workspaces']} linked workspace(s). Search it with kb-compass before re-deriving something the user may already know." + (f" Needs attention: {'; '.join(bits)}. Mention this only if relevant." if bits else ""))
    L = []
    if b["changed"]: L += [f"{len(b['changed'])} fact(s) no longer match their source:"] + [f"  {r['note']}: {r['claim']}\n    {r.get('detail', '')}" for r in b["changed"][:5]]
    if b["inbox"]: L += [f"{len(b['inbox'])} capture(s) to sort, oldest first:"] + [f"  {x}" for x in b["inbox"][:5]]
    if b["check"]: L += ["One page worth checking:"] + [f"  {p['id']} ({p['why']})" for p in b["check"]]
    if b["missing_workspaces"]: L.append("Linked folders not found: " + ", ".join(b["missing_workspaces"]))
    show(a, b, L or ["Nothing needs you today."])


def cmd_page(a):
    h = home(a); b = brief(h); st = K.Store(h.db); e = lambda s: html.escape(str(s)); rows = []
    for p in sorted(st.pages(), key=lambda p: -(p["updated"] or 0)):
        f = Path(h.folders().get(p["source"], "")) / p["path"]; s = st.db.execute("select body from sections where id=? limit 1", (p["id"],)).fetchone()
        rows.append(dict(t=p["title"], s=p["source"], p=p["path"], u=f.as_uri() if f.is_absolute() else "", d=time.strftime("%d %b %Y", time.localtime(p["updated"])) if p["updated"] else "", x=squash(s[0])[:220] if s else ""))
    data = json.dumps(rows, ensure_ascii=False).replace("<", "\\u003c")
    todo = "".join(f"<li><b>{e(r['claim'] or r['note'])}</b><br>{e(r['note'])}: {e(r.get('detail', ''))}</li>" for r in b["changed"]); inbox = "".join(f"<li>{e(Path(x).stem)}</li>" for x in b["inbox"][:12]); chk = "".join(f"<li><b>{e(p['title'])}</b><br>{e(p['id'])}</li>" for p in b["check"])
    out = Path(a.out or h.root / ".kbmap" / "report.html")
    out.write_text(f"""<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Knowledge home</title><style>
:root{{color-scheme:light dark;--bg:light-dark(#dff1f7,#06222e);--p:light-dark(#fff,#0c3040);--i:light-dark(#06222e,#e3f3f8);--h:light-dark(#d6085a,#ff5c9a);--s:light-dark(#3d5f6d,#9fc0cc);--l:light-dark(#a9cad5,#28505f)}}*{{box-sizing:border-box;min-width:0}}
body{{margin:0;background:var(--bg);color:var(--i);font:16px/1.5 system-ui,sans-serif}}main{{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr)}}main>*{{padding:32px max(3vw,16px)}}aside{{background:var(--p);min-height:100vh}}h1{{font-size:34px;font-weight:500;margin:0 0 16px}}h2{{font-size:20px;font-weight:500;margin:26px 0 6px}}h2:first-child{{margin-top:0}}
input,select{{font:inherit;color:inherit;background:var(--p);border:1.5px solid var(--i);border-radius:6px;min-height:46px;padding:0 12px}}form{{display:flex;gap:8px;flex-wrap:wrap}}#q{{flex:1 1 240px}}ul{{list-style:none;padding:0;margin:0}}li{{padding:12px 0;border-bottom:1px solid var(--l);overflow-wrap:anywhere}}a{{color:inherit;font-weight:600}}small,.c{{color:var(--s)}}.hot{{color:var(--h)}}@media(max-width:760px){{main{{grid-template-columns:minmax(0,1fr)}}aside{{min-height:0}}}}</style>
<main><section><h1>{b['pages']:,} pages in {b['workspaces'] + 1} places</h1><form id="f"><input id="q" type="search" placeholder="Filter by title, path or opening words" aria-label="Filter pages"><select id="w" aria-label="Workspace"><option value="">Everywhere</option>{"".join(f"<option>{e(n)}</option>" for n in h.folders())}</select></form><p class="c" id="n" role="status"></p><ul id="r"></ul></section>
<aside><h2 class="{'hot' if todo else ''}">{'Facts that no longer match' if todo else 'Every sourced fact still matches'}</h2><ul>{todo}</ul><h2>{'To sort: ' + str(len(b['inbox'])) if inbox else 'Inbox is empty'}</h2><ul>{inbox}</ul>{'<h2>One page worth checking</h2><ul>' + chk + '</ul>' if chk else ''}<p><small>Made {dt.datetime.now():%d %B %Y, %H:%M}. Run <code>kb.py page</code> to refresh.</small></p></aside></main>
<script>{{const D={data},$=i=>document.getElementById(i),el=(t,x)=>{{const n=document.createElement(t);n.textContent=x;return n}};
const go=()=>{{const q=$('q').value.toLowerCase().split(/\\s+/).filter(Boolean),w=$('w').value,m=D.filter(d=>(!w||d.s===w)&&q.every(x=>(d.t+' '+d.p+' '+d.x).toLowerCase().includes(x)));$('n').textContent=m.length+' pages'+(m.length>100?', newest 100 shown':'');$('r').replaceChildren(...m.slice(0,100).map(d=>{{const l=document.createElement('li'),a=el('a',d.t);a.href=d.u;const s=el('small',d.s+' / '+d.p+' · '+d.d);l.append(a,document.createElement('br'),el('span',d.x),document.createElement('br'),s);return l}}))}};$('q').oninput=$('w').onchange=go;$('f').onsubmit=e=>e.preventDefault();go()}}</script></html>""", encoding="utf8")
    print(f"Wrote {out}")


def main():
    if len(sys.argv) > 1 and sys.argv[1] in PASS:       # upkeep commands come from the core, pointed at the home index
        h = home(argparse.Namespace(home=None)); h.sync(); sys.argv = [sys.argv[0], sys.argv[1], "--db", str(h.db), *sys.argv[2:]]; return K.main()
    ap = argparse.ArgumentParser(description=__doc__, epilog="Also: " + ", ".join(sorted(PASS)) + " (see kbmap.py)"); s = ap.add_subparsers(dest="cmd", required=True)
    def add(n, f, hlp):
        p = s.add_parser(n, help=hlp); p.set_defaults(f=f); p.add_argument("--home"); p.add_argument("--json", action="store_true"); return p
    p = add("init", cmd_init, "create a knowledge home"); p.add_argument("folder"); p.add_argument("--no-default", action="store_true", help="don't remember it as the default")
    p = add("discover", cmd_discover, "list workspaces you could link"); p.add_argument("folder"); p.add_argument("--depth", type=int, default=3)
    p = add("link", cmd_link, "include folders, read-only"); p.add_argument("folders", nargs="+"); p.add_argument("--name")
    p = add("unlink", cmd_unlink, "stop including a folder"); p.add_argument("name")
    p = add("sync", cmd_sync, "re-read what changed"); p.add_argument("--force", action="store_true")
    p = add("add", cmd_add, "capture a thought"); p.add_argument("text", nargs="*"); p.add_argument("--title"); p.add_argument("--source", help="where it came from"); p.add_argument("--force", action="store_true")
    p = add("save", cmd_save, "keep a copy of a source file"); p.add_argument("file")
    p = add("done", cmd_done, "mark captures as sorted"); p.add_argument("items", nargs="+")
    p = add("find", cmd_find, "search everything"); p.add_argument("query", nargs="+"); p.add_argument("-n", type=int, default=6); p.add_argument("--source")
    p = add("show", cmd_show, "print a page or entry by its id"); p.add_argument("id"); p.add_argument("--line", type=int, default=1); p.add_argument("--lines", type=int, default=120)
    p = add("inputs", cmd_inputs, "see and switch on code, tests, config, history and other sources"); p.add_argument("--workspace"); p.add_argument("--on", help="comma-separated modules"); p.add_argument("--off")
    V.commands(add, home, show)
    p = add("verify", cmd_verify, "check facts against their sources"); p.add_argument("note", nargs="?"); p.add_argument("--all", action="store_true")
    p = add("brief", cmd_brief, "what needs attention"); p.add_argument("--hook", action="store_true")
    p = add("page", cmd_page, "make a browsable page"); p.add_argument("--out")
    a = ap.parse_args(); a.f(a)


if __name__ == "__main__":
    try: main()
    except BrokenPipeError: os._exit(0)

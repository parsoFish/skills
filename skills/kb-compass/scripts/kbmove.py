"""Moves pages from linked workspaces into the knowledge home, in stages, without ever editing an original. Used by kb.py.

linked  -> the original is read where it is (the starting point)
copied  -> the home has a copy, the original is still in charge, and drift between them is reported
managed -> the home's page is in charge, and the original should become a pointer to it
"""
import datetime as dt, hashlib, json, re, sys
from pathlib import Path, PurePosixPath
from kbdocs import title_of
from kbinputs import SECRET
from kbstore import Store

FRONT = re.compile(r"\A---\n(.*?)\n---[ \t]*(?:\n|\Z)", re.S)
MOVABLE = {".md", ".mdx", ".markdown", ".txt"}
sha = lambda s: hashlib.sha256(s.encode()).hexdigest()[:16]


def front(text):
    """Simple `key: value` front matter. Lines it doesn't understand stay as they are under '_rest'."""
    m = FRONT.match(text); d = {}; rest = []
    if not m: return d, text
    for l in m[1].splitlines():
        k = re.match(r"([A-Za-z_][\w-]*):\s*(.*)$", l)
        if not k: rest.append(l); continue
        v = k[2].strip()
        try: v = json.loads(v) if v.startswith('"') else v
        except ValueError: pass
        if v == "": rest.append(l)
        else: d[k[1]] = v
    if rest: d["_rest"] = rest
    return d, text[m.end():]


def join(d, body):
    plain = lambda v: re.fullmatch(r"[\w.:/@ +-]+", v) and ": " not in v
    ls = [f"{k}: {v if plain(str(v)) else json.dumps(str(v), ensure_ascii=False)}" for k, v in d.items() if k != "_rest"]
    return "---\n" + "\n".join(ls + d.get("_rest", [])) + "\n---\n" + body


def relink(body, ws, path):
    """A relative link would break in its new place, so it becomes the text plus the page's id."""
    here = PurePosixPath(path).parent
    def one(m):
        u = m[3]
        if re.match(r"[a-z][\w+.-]*:|#|/|<", u, re.I): return m[0]
        parts = []
        for x in (here / u.split("#")[0]).parts:
            if x == "..": parts = parts[:-1]
            elif x != ".": parts.append(x)
        return f"{m[2] or 'image'} (`{ws}:{'/'.join(parts)}`)"
    return re.sub(r"(!?)\[([^\]]*)\]\(\s*([^)\s]+)[^)]*\)", one, body)


def state(h, note):
    """Where a moved page stands against its original."""
    d, body = front((h.root / note).read_text(encoding="utf8", errors="replace"))
    if "origin" not in d or "stage" not in d: return None
    ws, _, p = d["origin"].partition(":"); t, err = h.source_text(ws, p); r = dict(note=note, origin=d["origin"], stage=d["stage"], edited=sha(body) != d.get("copy_hash"))
    if err: r["state"] = "original missing"
    elif sha(t) == d.get("origin_hash"): r["state"] = "in step" if d["stage"] == "copied" else "original not replaced yet"
    elif d["stage"] == "managed" and f"notes/{PurePosixPath(note).name}" in t: r["state"] = "done"
    else: r["state"] = "original changed"
    return r


def moved(h): return [s for s in (state(h, n) for n in h.notes()) if s]


def label(h, note, row):
    s = state(h, note)
    if not s: return
    row.update(origin=s["origin"], stage=s["stage"])
    if s["state"] == "original changed": row.update(trust="CHANGED", why=f"{s['origin']} was edited after it was {'copied' if s['stage'] == 'copied' else 'taken over'}, so read both")
    elif s["stage"] == "copied" and row["trust"] == "UNSOURCED": row.update(trust="COPY", why=f"same as its original, {s['origin']}" if not s["edited"] and s["state"] == "in step" else f"copied from {s['origin']}")


def dedupe(h, rows):
    """A page and its copy should not both take up room, unless they disagree."""
    hide = {r["origin"] for r in rows if r.get("origin") and r["trust"] != "CHANGED"}
    return [r for r in rows if r["id"] not in hide]


def commands(add, home, show):
    def cmd_move(a):
        h = home(a); h.sync(); st = Store(h.db); have = {s["origin"]: s for s in moved(h)}
        for ref in a.pages:
            page = st.get(ref); ws, _, p = page["id"].partition(":")
            if ws == "home": sys.exit(f"{page['id']} is already in the knowledge home.")
            if PurePosixPath(p).suffix.lower() not in MOVABLE: sys.exit(f"{page['id']} isn't Markdown or plain text. Write a note from it instead, with a quote as evidence.")
            t, err = h.source_text(ws, p)
            if err: sys.exit(f"{page['id']}: {err}.")
            if SECRET.search(t) and not a.force: sys.exit(f"{page['id']} looks like it contains a password or key, so it wasn't copied. Use --force if it's a false alarm.")
            old = have.get(page["id"]); d, body = front(t); body = relink(body, ws, p)
            if old and not a.refresh: print(f"Already moved: {old['note']} ({old['stage']}, {old['state']})."); continue
            if old and old["stage"] == "managed": sys.exit(f"{old['note']} is already in charge, so it won't be overwritten from {page['id']}. Merge the difference by hand.")
            if old and old["edited"]: sys.exit(f"{old['note']} was edited since it was copied, so refreshing would lose that. Merge by hand, or delete the note and move the page again.")
            if a.to and len(a.pages) > 1: sys.exit("--to works with one page at a time.")
            f = h.root / old["note"] if old else h.root / "notes" / (a.to or slug_for(h, ws, p, page["title"]))
            if (h.root / "notes").resolve() not in f.resolve().parents or f.suffix != ".md": sys.exit("--to must be a .md name inside notes/.")
            if f.exists() and not old: sys.exit(f"{f.relative_to(h.root)} already exists. Choose another name with --to.")
            f.parent.mkdir(parents=True, exist_ok=True)
            keep = {k: v for k, v in d.items() if k not in ("title", "origin", "stage", "origin_hash", "copy_hash", "copied")}
            f.write_text(join({"title": page["title"], "origin": page["id"], "stage": "copied", "copied": f"{dt.date.today()}", "origin_hash": sha(t), "copy_hash": sha(body), **keep}, body), encoding="utf8")
            print(f"{'Refreshed' if old else 'Copied'}: {page['id']} -> {f.relative_to(h.root)}. The original is still in charge.")

    def cmd_moves(a):
        h = home(a); h.sync(); ms = moved(h); st = Store(h.db); ps = [p for p in st.rescore() if p["source"] != "home" and (not a.workspace or p["source"] == a.workspace)]
        gone = {m["origin"]: m for m in ms}; left = [p for p in ps if p["id"] not in gone]
        ready = sorted((p for p in left if not p["broken"] and PurePosixPath(p["path"]).suffix.lower() in MOVABLE), key=lambda p: -p["reach"])[:a.n]
        by = {}
        for p in ps: x = by.setdefault(p["source"], dict(pages=0, copied=0, managed=0)); x["pages"] += 1; x.update({gone[p["id"]]["stage"]: x[gone[p["id"]]["stage"]] + 1} if p["id"] in gone else {})
        d = dict(progress=by, moved=ms, next=[dict(id=p["id"], title=p["title"], check_first=bool(p["overdue"])) for p in ready], fix_links_first=sum(bool(p["broken"]) for p in left))
        show(a, d, [f"{k}: {v['managed']} managed, {v['copied']} copied, {v['pages'] - v['managed'] - v['copied']} still only linked" for k, v in by.items()]
             + [f"  {m['note']}  {m['stage']}, {m['state']}" for m in ms if m["state"] != "done"]
             + (["Most used pages that could move next:"] + [f"  {x['id']}{'  (check it is still right first)' if x['check_first'] else ''}" for x in d["next"]] if d["next"] else []))

    def cmd_takeover(a):
        h = home(a); n = a.note if a.note.startswith("notes/") else f"notes/{a.note}"; f = h.root / n
        if n not in h.notes(): sys.exit(f"No note called {a.note}.")
        s = state(h, n)
        if not s: sys.exit(f"{n} was not moved from anywhere, so it is already yours.")
        if s["stage"] == "managed": sys.exit(f"{n} is already in charge ({s['state']}).")
        if s["state"] == "original changed": sys.exit(f"{s['origin']} changed after it was copied. Run `move {s['origin']} --refresh` first, so nothing is lost.")
        bad = [r for r in h.verify(n) if r["status"] in ("changed", "gone", "unreadable")]
        if bad: sys.exit(f"{len(bad)} fact(s) in {n} don't match their source. Fix those first.")
        d, body = front(f.read_text(encoding="utf8")); d["stage"] = "managed"; d["managed"] = f"{dt.date.today()}"; f.write_text(join(d, body), encoding="utf8")
        print(f"{n} is now in charge.\n{s['origin']} has not been touched. If its owner agrees, replace its content with:\n\n# {d.get('title', Path(n).stem)}\n\nThis page moved to the shared knowledge base: `notes/{PurePosixPath(n).name}`.")

    p = add("move", cmd_move, "copy pages into the knowledge home, leaving the originals in charge"); p.add_argument("pages", nargs="+"); p.add_argument("--to", help="file name inside notes/"); p.add_argument("--refresh", action="store_true", help="copy again after the original changed"); p.add_argument("--force", action="store_true")
    p = add("moves", cmd_moves, "how far the move has got, and what could go next"); p.add_argument("--workspace"); p.add_argument("-n", type=int, default=5)
    p = add("take-over", cmd_takeover, "put the home's copy in charge"); p.add_argument("note")


def slug_for(h, ws, p, title):
    s = lambda x: re.sub(r"[^\w]+", "-", x.lower()).strip("-_")[:60].rstrip("-") or "page"
    stem = PurePosixPath(p).stem; base = s(title) if stem.lower() in ("readme", "index", "_index") else s(stem)
    return next(f"{x}.md" for x in (base, f"{s(ws)}-{base}", s(f"{ws}-{PurePosixPath(p).with_suffix('')}"), f"{s(ws)}-{base}-{sha(p)[:6]}") if not (h.root / "notes" / f"{x}.md").exists())

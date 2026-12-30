#!/usr/bin/env python3
"""kbmap: search, score and maintain a knowledge base. Python 3.9+, no dependencies.

Local files only: nothing is sent anywhere, and source documents are never edited.
"""
import argparse, csv, datetime as dt, fnmatch, html, io, json, math, os, re, subprocess, sys, time
from collections import Counter
from pathlib import PurePosixPath, Path
from urllib.parse import urlparse
sys.dont_write_bytecode = True      # leave no __pycache__ in the installed skill
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kbdocs import DAY, DOC_EXT, SKIP, STATE, analyse, drift, git, history, norm, touch_index
from kbstore import Store


# ---------- commands ----------
def match(path, pats):
    p = path.lower(); n = p.rsplit("/", 1)[-1]
    return next((k for k in pats if fnmatch.fnmatch(p, k.lower()) or fnmatch.fnmatch(n, k.lower())), None)


def settings(path, text, cfg):
    front = text[:1500].split("\n---", 1)[0] if text.startswith("---") else ""
    m = re.search(r"^review_cycle_days:\s*(\d+)", front, re.M)
    k = match(path, cfg["cycles"])
    cyc = int(m.group(1)) if m else cfg["cycles"][k] if k else cfg["default_cycle_days"]
    keep = bool(re.search(r"^keep:\s*true", front, re.M)) or bool(match(path, cfg["keep"]))
    r = re.search(r"^(?:last_)?reviewed:\s*[\"']?(\d{4}-\d\d-\d\d)", front, re.M)
    return max(1, cyc), int(keep), parse_date(r.group(1)) if r else None


def parse_date(s):
    s = (s or "").strip()
    for f in ("%Y-%m-%d", "%d/%m/%Y"):
        try: return dt.datetime.strptime(s[:10], f).timestamp()
        except ValueError: pass
    try: return dt.datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()
    except ValueError: return None


def collect(root, cfg):
    root = Path(root).resolve()
    if not root.is_dir(): sys.exit(f"{root} is not a folder.")
    isgit = git(root, "rev-parse", "--is-inside-work-tree").stdout.strip() == "true" if have_git() else False
    if isgit:
        o = git(root, "ls-files", "-z", "--cached", "--others", "--exclude-standard").stdout
        paths = [p for p in o.split("\0") if p and not SKIP & set(p.split("/"))]
    else:
        paths = []
        for d, ds, fs in os.walk(root):
            ds[:] = [x for x in ds if x not in SKIP and not x.startswith(".")]
            paths += [norm(os.path.relpath(os.path.join(d, f), root)) for f in fs]
    texts = {}
    for p in paths:
        f = root / p
        if PurePosixPath(p).suffix.lower() in DOC_EXT and not match(p, cfg["exclude"]) and f.is_file() and not f.is_symlink() and f.stat().st_size < 3_000_000:
            texts[p] = f.read_text(encoding="utf8", errors="replace")
    return root, isgit, paths, texts


def have_git():
    try: return subprocess.run(["git", "--version"], capture_output=True).returncode == 0
    except OSError: return False


def cmd_scan(a):
    st = Store(a.db or Path(a.folder) / STATE / "kb.db", True); cfg = st.config()
    root, isgit, paths, texts = collect(a.folder, cfg)
    if not texts: sys.exit("No documents found (" + ", ".join(sorted(DOC_EXT)) + ").")
    src = (a.source or root.name).replace(":", "-"); info = analyse(texts, paths); notes = []
    hist = history(root) if isgit else []
    tch = touch_index(hist); now = time.time()
    if isgit and git(root, "rev-parse", "--is-shallow-repository").stdout.strip() == "true":
        notes.append("This is a shallow clone, so edit history is incomplete and rankings are unreliable. Run `git fetch --unshallow` (or set fetch-depth: 0 in CI).")
    if not isgit: notes.append("No git history here: dates come from the file system and the ranking uses page length and links only.")
    bad = sum(1 for v in info.values() if v["broken"])
    if len(info) >= 10 and bad / len(info) > .2:
        notes.append(f"{bad} of {len(info)} pages have links that don't resolve. That usually means the site generator rewrites links, so broken-link flags are off for this source.")
        for v in info.values(): v["broken"] = []
    reads = load_reads(a.reads) if a.reads else {}
    pages = []; hit = 0
    for p, t in texts.items():
        v = info[p]; ts = tch.get(p, []); cyc, keep, rev = settings(p, t, cfg)
        r = None
        if reads:
            r = next((reads[k] for k in (p, p.lower(), "/" + p, v["title"].lower(), re.sub(r"(/?(index|readme))?\.\w+$", "", p, flags=re.I).lower()) if k in reads), None)
            hit += r is not None; r = r or 0
        up = ts[-1] if ts else (root / p).stat().st_mtime
        pages.append(dict(id=f"{src}:{p}", source=src, path=p, title=v["title"], url=None, words=v["words"], edits=len(ts) if isgit else None,
                          edits_year=sum(x > now - 365 * DAY for x in ts) if isgit else None, reads=r, refs=v["refs"], updated=up, reviewed=rev,
                          cycle=cyc, keep=keep, broken=v["broken"][:20], changed_files=drift(v["names"], tch, up)[0] if ts else 0,
                          reads_from="import" if reads else None))
    if reads: notes.append(f"Matched read counts for {hit} of {len(pages)} pages." + (" Check the path column: most did not match." if hit < len(pages) / 4 else ""))
    else: notes.append("No read counts supplied, so use is judged from incoming links alone. Add --reads analytics.csv if you have them.")
    ps = st.replace(src, pages, texts)
    summary(st, [p for p in ps if p["source"] == src], notes, a)


def headers(row):
    H = [h.strip().lower() for h in row]
    def f(rx, no=None): return next((i for i, h in enumerate(H) if re.search(rx, h) and not (no and re.search(no, h))), None)
    return dict(path=f(r"^(path|url|link|id|slug|page ?url)$"), title=f(r"title|article|^name|^page$"), reads=f(r"read|view|visit|hits", r"last|date"),
                refs=f(r"^refs?$|reference|inbound|incoming|backlink|cited|citation"), days=f(r"^age|days", r"cycle|interval"),
                updated=f(r"updated|modified|edited", r"days|by"), reviewed=f(r"review(ed)?_?(at|on|date)?$|verified|checked", r"by|cycle"),
                cycle=f(r"cycle|interval"), edits=f(r"^edits$|versions?|revisions?|^changes$"), words=f(r"words|length"), body=f(r"^(body|content|text)$"), type=f(r"type|category|space"))


def read_csv(path):
    try: t = Path(path).read_text(encoding="utf-8-sig")
    except OSError as e: sys.exit(f"Can't read {path}: {e.strerror}")
    csv.field_size_limit(50_000_000)
    rows = list(csv.reader(io.StringIO(t), delimiter="\t" if "\t" in t.split("\n", 1)[0] else ","))
    if len(rows) < 2: sys.exit(f"{path} has no rows.")
    return headers(rows[0]), [r for r in rows[1:] if any(c.strip() for c in r)]


def number(v):
    try: return float(re.sub(r"[,\s]", "", v)) if v and v.strip() else None
    except ValueError: return None


def load_reads(path):
    h, rows = read_csv(path); out = {}
    if h["reads"] is None: sys.exit("The reads file needs a column named reads or views.")
    for r in rows:
        n = number(r[h["reads"]]) if h["reads"] < len(r) else None
        for k in ("path", "title"):
            if h[k] is not None and h[k] < len(r) and n is not None:
                x = r[h[k]].strip(); x = urlparse(x).path if "://" in x else x
                for y in {x, x.lower(), x.strip("/").lower(), x.strip("/")}:
                    if y: out[y] = n
    return out


def cmd_import(a):
    st = Store(a.db or Path(STATE) / "kb.db", True); cfg = st.config(); h, rows = read_csv(a.csv); now = time.time()
    if h["title"] is None and h["path"] is None: sys.exit("The file needs a title or path column.")
    src = (a.source or Path(a.csv).stem).replace(":", "-"); pages = []; texts = {}; seen = Counter(); undated = 0
    for r in rows:
        g = lambda k: r[h[k]].strip() if h[k] is not None and h[k] < len(r) else ""
        path = g("path") or g("title"); seen[path] += 1
        if not path: continue
        if seen[path] > 1: path += f" ({seen[path]})"
        d = number(g("days")); up = now - d * DAY if d is not None else parse_date(g("updated")); undated += up is None
        cyc, keep, _ = settings(f"{g('type')}/{path}", "", cfg); body = g("body"); texts[path] = body or g("title")
        w = number(g("words"))
        pages.append(dict(id=f"{src}:{path}", source=src, path=path, title=g("title") or path, url=path if re.match(r"https?://", path) else None,
                          words=w if w is not None else len(body.split()) if body else None, edits=number(g("edits")), edits_year=None, reads=number(g("reads")), refs=number(g("refs")),
                          updated=up, reviewed=parse_date(g("reviewed")), cycle=int(number(g("cycle")) or cyc), keep=keep, broken=[], changed_files=0, reads_from="import" if h["reads"] is not None else None))
    notes = []
    if h["edits"] is None and h["words"] is None and h["body"] is None:
        notes.append("No edits, words or body column, so there's nothing to predict errors from: the ranking is by use only. Adding an edits or words column is the biggest improvement you can make.")
    if undated: notes.append(f"{undated} rows have no readable date and are treated as never checked. Dates with slashes are read as day/month/year.")
    ps = st.replace(src, pages, texts); summary(st, [p for p in ps if p["source"] == src], notes, a)


def slim(p, n=0):
    d = {k: p[k] for k in ("id", "title", "priority", "likelihood", "reach", "group", "words", "edits", "reads", "refs", "days_since_check", "cycle", "overdue", "broken", "reasons")}
    for k in ("priority", "likelihood", "reach"): d[k] = round(d[k] * 100)
    if n: d["rank"] = n
    return d


def summary(st, ps, notes, a):
    c = Counter(p["group"] for p in ps)
    if a.json: return print(json.dumps(dict(source=ps[0]["source"], pages=len(ps), groups=c, broken=sum(bool(p["broken"]) for p in ps), notes=notes, index=str(st.path)), indent=1))
    print(f"Indexed {len(ps)} pages from {ps[0]['source']} into {st.path}")
    for k, v in c.most_common(): print(f"  {v:>6}  {k}")
    for n in notes: print("Note:", n)


def cmd_queue(a):
    st = Store(find_db(a)); ps = [p for p in st.rescore() if not a.source or p["source"] == a.source]
    if a.archive: ps = [p for p in ps if p["group"] == "Archive candidate"]; ps.sort(key=lambda p: -(p["days_since_check"] or 1e9))
    else: ps.sort(key=lambda p: -p["priority"])
    rows = [slim(p, i) for i, p in enumerate(ps[:a.n], 1)]
    if a.json: return print(json.dumps(rows, indent=1))
    for r in rows: print(f"{r['rank']:>3}. [{r['priority']:>3}] {r['id']}\n       {r['title']} | {', '.join(r['reasons']) or 'ranked on size, edits and links'}")


def trust(p):
    if p["broken"]: return "CHECK", f"has {len(p['broken'])} broken link(s)"
    if p["overdue"]: return "UNVERIFIED", "no check on record" if p["days_since_check"] is None else f"last checked or edited {p['days_since_check']} days ago, cycle is {p['cycle']}"
    if p["reviewed"] and p["reviewed"] >= (p["updated"] or 0): return "REVIEWED", f"reviewed {p['days_since_check']} days ago"
    return "RECENT", f"edited {p['days_since_check']} days ago, not reviewed"


def cmd_find(a):
    st = Store(find_db(a)); w = [x for x in re.findall(r"\w+", " ".join(a.query)) if len(x) > 1]
    if not w: sys.exit("Give me some words to look for.")
    stop = set("the a an is are was of to in on for and or how do does what why when where which who can i we it our my be with from this that should".split())
    w = [x for x in w if x.lower() not in stop] or w; pages = {p["id"]: p for p in st.pages()}
    q = " OR ".join(f'"{x}"' for x in w); seen = {}
    for r in st.db.execute("select id, heading, line, snippet(sections,3,'','',' ... ',40) s, bm25(sections,0,6,4,1) b from sections where sections match ? order by b limit ?", (q, a.n * 12)):
        if r["id"] not in seen and (not a.source or pages[r["id"]]["source"] == a.source): seen[r["id"]] = r
    rows = []
    for i, r in list(seen.items())[:a.n]:
        p = pages[i]; t, why = trust(p)
        rows.append(dict(id=i, title=p["title"], section=r["heading"], line=r["line"], trust=t, why=why, reasons=p["reasons"], excerpt=" ".join(r["s"].split())))
    if a.json: return print(json.dumps(rows, indent=1))
    if not rows: print("Nothing matched. The knowledge base may not cover this.")
    for r in rows: print(f"{r['id']}:{r['line']}  [{r['trust']}: {r['why']}]\n  {r['title']} > {r['section']}\n  {r['excerpt']}\n")


def cmd_used(a):
    st = Store(find_db(a))
    for r in a.pages: st.log("usage.jsonl", dict(id=st.get(r)["id"], time=time.time()))
    print(f"Logged {len(a.pages)} use(s).")


def cmd_review(a):
    st = Store(find_db(a)); p = st.get(a.page)
    st.log("reviews.jsonl", dict(id=p["id"], time=time.time(), verdict=a.verdict, by=a.by, note=a.note, rank_score=round(p["priority"] * 100)))
    st.rescore(); print(f"Recorded: {p['id']} was {a.verdict}. Next check due in {p['cycle']} days.")


def cmd_stats(a):
    st = Store(find_db(a)); ps = st.rescore(); rv = st.read_log("reviews.jsonl"); wrong = [r for r in rv if r["verdict"] != "correct"]
    d = dict(pages=len(ps), sources=Counter(p["source"] for p in ps), groups=Counter(p["group"] for p in ps), overdue=sum(p["overdue"] for p in ps),
             broken=sum(bool(p["broken"]) for p in ps), reviews=len(rv), reviews_that_found_errors=len(wrong), hit_rate=round(len(wrong) / len(rv), 2) if rv else None)
    if a.json: return print(json.dumps(d, indent=1))
    for k, v in d.items(): print(f"{k.replace('_', ' ')}: {dict(v) if isinstance(v, Counter) else v}")
    if rv and len(rv) < 30: print("Fewer than 30 reviews so far, so treat the hit rate as a rough guide.")


def cmd_check(a):
    """For pull requests: broken links in changed docs, and docs that mention changed files."""
    cfg = Store(Path(a.folder) / STATE / "kb.db", True).config(); root, isgit, paths, texts = collect(a.folder, cfg)
    if not isgit: sys.exit("check needs a git repository.")
    r = git(root, "diff", "--name-only", "--relative", f"{a.since}...HEAD")
    if r.returncode: sys.exit(f"Can't compare with {a.since}: {r.stderr.strip()}")
    ch = set(r.stdout.split("\n")) - {""}; info = analyse(texts, paths)
    total = sum(bool(v["broken"]) for v in info.values()); generated = len(info) >= 10 and total / len(info) > .2
    gone = {p for p in ch if p not in set(paths)}
    broken = {} if generated else {p: v["broken"] for p, v in info.items() if v["broken"] and (p in ch or any(norm(os.path.join(os.path.dirname(p), b.split("#")[0])) in gone for b in v["broken"]))}
    touch = {p: sorted(v["names"] & ch) for p, v in info.items() if v["names"] & ch and p not in ch}
    if a.json: print(json.dumps(dict(broken=broken, may_need_update=touch), indent=1))
    else:
        for p, b in broken.items(): print(f"BROKEN {p}: {', '.join(b)}")
        for p, n in touch.items(): print(f"LOOK   {p} mentions {', '.join(n[:4])}, changed here")
        if generated: print("Note: this site rewrites links, so broken-link checks were skipped.")
        if not broken and not touch: print("No documentation problems found in this change.")
    if broken: sys.exit(1)


def cmd_report(a):
    st = Store(find_db(a)); ps = sorted(st.rescore(), key=lambda p: -p["priority"]); out = Path(a.out or st.dir / "report.html")
    e = lambda s: html.escape(str(s)); W, H = 900, 420; pts = []
    top = {p["id"] for p in ps[:max(1, math.ceil(len(ps) / 5))]}
    for p in reversed(ps[:3000]):
        x, y = 40 + p["reach"] * (W - 60), H - 40 - p["likelihood"] * (H - 60); hot = p["id"] in top
        pts.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="4.5" class="{"h" if hot else "o"}"><title>{e(p["title"])}: priority {p["priority"] * 100:.0f}. {e(", ".join(p["reasons"]))}</title></circle>')
    rows = "".join(f'<tr><td><b>{e(p["title"])}</b><br><small>{e(p["id"])}</small></td><td>{e(p["group"])}</td><td>{e(", ".join(p["reasons"]) or "size, edits and links")}</td><td class="n">{p["priority"] * 100:.0f}<i style="width:{p["priority"] * 100:.0f}%"></i></td></tr>' for p in ps[:a.n])
    c = Counter(p["group"] for p in ps); m = max(c.values())
    bars = "".join(f'<div class="b"><span>{e(k)}</span><i style="width:{v / m * 60:.1f}%"></i><b>{v:,}</b></div>' for k, v in c.most_common())
    out.write_text(f"""<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Knowledge base review</title><style>
:root{{color-scheme:light dark;--bg:light-dark(#dff1f7,#06222e);--p:light-dark(#fff,#0c3040);--i:light-dark(#06222e,#e3f3f8);--h:light-dark(#d6085a,#ff5c9a);--t:light-dark(#00789c,#4cc3e6);--l:light-dark(#a9cad5,#28505f)}}
*{{box-sizing:border-box}}body{{margin:0;background:var(--bg);color:var(--i);font:16px/1.5 system-ui,sans-serif}}section{{padding:36px max(5vw,16px)}}section>*{{max-width:1100px;margin-inline:auto}}.w{{background:var(--p)}}
h1,h2{{font-weight:500;line-height:1.1;margin-top:0}}h1{{font-size:38px}}svg{{display:block;width:100%}}svg text{{fill:var(--i);font-size:14px}}.h{{fill:var(--h)}}.o{{fill:none;stroke:var(--t);stroke-width:1.5}}table{{border-collapse:collapse;width:100%}}td,th{{text-align:left;padding:10px 10px 10px 0;border-bottom:1px solid var(--l);vertical-align:top;overflow-wrap:anywhere}}i{{display:block;height:9px;background:var(--h);border-radius:0 4px 4px 0}}td.n{{width:16%}}.b{{display:grid;grid-template-columns:190px 1fr;align-items:center;margin:8px auto}}.b i{{background:var(--t);display:inline-block}}.b span{{grid-row:span 2}}small{{opacity:.75}}</style>
<section><h1>{len(top):,} of {len(ps):,} pages deserve the next review</h1><p>Each dot is a page. Higher means more likely to need a correction, based on length and edit history. Further right means more used. Filled dots are the top 20% to review.</p>
<svg viewBox="0 0 {W} {H}" role="img" aria-label="Pages by use and likelihood of needing correction"><path d="M40 {H - 40}H{W - 10}M40 10V{H - 40}" stroke="var(--l)"/>{"".join(pts)}<text x="{W - 10}" y="{H - 14}" text-anchor="end">More used</text><text x="46" y="20">More likely to need correcting</text></svg></section>
<section class="w"><h2>Review these first</h2><table><tr><th>Page</th><th>Group</th><th>Why</th><th>Priority</th></tr>{rows}</table></section>
<section><h2>What to do with everything else</h2>{bars}<p><small>Made {dt.date.today():%d %B %Y}. Priority predicts where corrections are likely. It doesn't prove a page is wrong.</small></p></section></html>""", encoding="utf8")
    print(f"Wrote {out}")


def find_db(a):
    if a.db: return a.db
    here = Path.cwd()
    return next((d / STATE / "kb.db" for d in (here, *here.parents) if (d / STATE / "kb.db").exists()), here / STATE / "kb.db")


def main():
    ap = argparse.ArgumentParser(description=__doc__); s = ap.add_subparsers(dest="cmd", required=True)
    def add(n, f, h):
        p = s.add_parser(n, help=h); p.set_defaults(f=f); p.add_argument("--db", help="index file; share one to combine sources"); p.add_argument("--json", action="store_true"); return p
    p = add("scan", cmd_scan, "index a folder or repo"); p.add_argument("folder", nargs="?", default="."); p.add_argument("--source"); p.add_argument("--reads", help="CSV of path or title, and reads")
    p = add("import", cmd_import, "index a CSV export from any wiki"); p.add_argument("csv"); p.add_argument("--source")
    p = add("find", cmd_find, "search, with a trust label on each result"); p.add_argument("query", nargs="+"); p.add_argument("-n", type=int, default=5); p.add_argument("--source")
    p = add("queue", cmd_queue, "what to review next"); p.add_argument("-n", type=int, default=10); p.add_argument("--source"); p.add_argument("--archive", action="store_true", help="list archive candidates")
    p = add("review", cmd_review, "record that a person checked a page"); p.add_argument("page"); p.add_argument("--verdict", choices=["correct", "fixed", "wrong"], required=True); p.add_argument("--by", default=""); p.add_argument("--note", default="")
    p = add("used", cmd_used, "log that a page informed an answer"); p.add_argument("pages", nargs="+")
    add("stats", cmd_stats, "counts, and how often reviews found errors")
    p = add("check", cmd_check, "docs problems in a branch, for CI"); p.add_argument("folder", nargs="?", default="."); p.add_argument("--since", default="origin/main")
    p = add("report", cmd_report, "visual report as one HTML file"); p.add_argument("--out"); p.add_argument("-n", type=int, default=25)
    a = ap.parse_args(); a.f(a)


if __name__ == "__main__":
    try: main()
    except BrokenPipeError: os._exit(0)

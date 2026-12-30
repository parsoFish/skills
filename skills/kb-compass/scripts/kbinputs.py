"""Input modules: each one turns a kind of source other than a document into searchable entries. Used by kb.py.

A module is: what it covers, how far its content can be trusted, which paths it claims, and a reader that returns
[(title, line, body)]. Modules are off until they are switched on for a workspace. Nothing here changes a source.
"""
import csv, hashlib, html, io, json, os, re, sqlite3, zipfile
from pathlib import Path, PurePosixPath
from kbdocs import CODE_EXT, DOC_EXT, SKIP, have_git, git

SECRET = re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY|\b(?:sk|pk|rk)[-_](?:live|test|ant|proj)[-_]\w{12,}|\bAKIA[0-9A-Z]{16}\b|\bgh[pousr]_\w{30,}|\bxox[abpr]-[\w-]{12,}|(?i:\b(?:\w+[_-])?(?:password|passwd|secret|api[_-]?key|token)\s*[\"']?\s*[:=]\s*[\"']?[^\s\"']{8,})")
PRIVATE = re.compile(r"(^|/)(\.env(?!\.(?:example|sample|template)$)[^/]*|\.netrc|\.npmrc|\.pypirc|id_(rsa|ed25519|ecdsa)[^/]*|[^/]*\.(pem|key|p12|pfx|jks|keychain)|secrets?/.*|\.ssh/.*|credentials[^/]*)$", re.I)
MAX = 400_000
CHUNK = 1800
TRUTH = {"source": ("SOURCE", "read straight from the {what}"),
         "record": ("RECORD", "from the {what}, true when it was written"),
         "talk": ("TALK", "from the {what}, said but not checked")}


def mask(text): return "\n".join("[line hidden: looks like a password or key]" if SECRET.search(l) else l for l in text.splitlines())


def named(rx, prefix=""):
    """A reader that starts a new entry at each named definition, keeping the comment just above it."""
    rx = re.compile(rx, re.M)
    def read(path, text):
        ls = text.splitlines(); at = []
        for m in rx.finditer(text):
            n = text.count("\n", 0, m.start() + len(m[0]) - len(m[0].lstrip("\n"))); top = n
            while top and n - top < 12 and re.match(r"\s*(#|//|/\*|\*|--|@|\"\"\")", ls[top - 1]): top -= 1
            at.append((top, n, next(g for g in m.groups() if g)))
        out = [(PurePosixPath(path).name, 1, "\n".join(ls[:at[0][0] if at else len(ls)])[:CHUNK])]
        for i, (top, n, name) in enumerate(at):
            end = at[i + 1][0] if i + 1 < len(at) else len(ls)
            out.append((prefix + name, n + 1, "\n".join(ls[top:max(end, n + 1)])[:CHUNK]))
        return [x for x in out if x[2].strip()]
    return read


def whole(path, text, step=60):
    ls = text.splitlines()
    return [(PurePosixPath(path).name, i + 1, "\n".join(ls[i:i + step])) for i in range(0, len(ls), step) if "".join(ls[i:i + step]).strip()]


def notebook(path, text):
    out = []
    for i, c in enumerate(json.loads(text).get("cells", []), 1):
        s = c.get("source", ""); s = "".join(s) if isinstance(s, list) else s
        if s.strip(): out.append((f"{PurePosixPath(path).stem}, cell {i} ({c.get('cell_type', 'cell')})", i, s[:CHUNK]))
    return out


def office(path, data):
    """Word and PowerPoint are zip files of XML. Reads the words only."""
    out = []; z = zipfile.ZipFile(io.BytesIO(data)); names = [n for n in z.namelist() if re.fullmatch(r"word/document\.xml|ppt/slides/slide\d+\.xml", n)]
    for n in sorted(names, key=lambda n: int((re.findall(r"\d+", n) or [0])[-1])):
        if z.getinfo(n).file_size > 20_000_000: continue
        x = z.read(n).decode("utf8", "replace"); ps = [html.unescape("".join(re.findall(r"<[wa]:t(?:\s[^>]*)?>([^<]*)</[wa]:t>", p))).strip() for p in re.split(r"</[wa]:p>", x)]; ps = [p for p in ps if p]
        if n.startswith("ppt"): out.append((f"{PurePosixPath(path).stem}, slide {len(out) + 1}", len(out) + 1, "\n".join(ps)))
        else: out += [(PurePosixPath(path).stem, i + 1, "\n".join(ps[i:i + 12])) for i in range(0, len(ps), 12)]
    return out


def said(c):
    if isinstance(c, str): return c
    return "\n".join(b.get("text", "") for b in c if isinstance(b, dict) and b.get("type") in (None, "text", "input_text", "output_text")) if isinstance(c, list) else ""


def conversation(path, text):
    """Agent session logs (.jsonl) grouped as question plus answer, or meeting captions (.vtt, .srt)."""
    if path.endswith((".vtt", ".srt")):
        ls = [l.strip() for l in text.splitlines() if l.strip() and "-->" not in l and not l.strip().isdigit() and not l.startswith("WEBVTT")]
        return [(PurePosixPath(path).stem, i + 1, re.sub(r"</?[^>]+>", "", "\n".join(ls[i:i + 25]))) for i in range(0, len(ls), 25)]
    out = []
    for n, l in enumerate(text.splitlines(), 1):
        try: d = json.loads(l)
        except ValueError: continue
        if not isinstance(d, dict): continue
        m = d.get("message") if isinstance(d.get("message"), dict) else d; role = m.get("role") or d.get("type"); t = said(m.get("content")).strip()
        if not t or role not in ("user", "assistant"): continue
        if role == "user" or not out: out.append([" ".join(t.split())[:90], n, f"{role}: {t}"])
        else: out[-1][2] += f"\n{role}: {t}"
    return [(a, b, c[:CHUNK * 2]) for a, b, c in out]


def feed(path, text):
    """Anything exported from another system: a JSON list, JSON lines or CSV with a title and some text."""
    if path.endswith(".csv"): rows = list(csv.DictReader(io.StringIO(text)))
    elif path.endswith(".jsonl"): rows = [json.loads(l) for l in text.splitlines() if l.strip()]
    else: rows = json.loads(text); rows = rows if isinstance(rows, list) else next((v for v in rows.values() if isinstance(v, list)), [])
    pick = lambda r, *ks: next((str(r[k]) for k in ks if r.get(k) not in (None, "", [])), "")
    out = []
    for i, r in enumerate(rows, 1):
        if not isinstance(r, dict): continue
        r = {str(k).lower(): v for k, v in r.items()}; key = pick(r, "number", "key", "id"); title = pick(r, "title", "summary", "subject", "name") or f"item {i}"
        notes = r.get("comments"); talk = "\n".join(c.get("body", "") for c in notes if isinstance(c, dict)) if isinstance(notes, list) else ""
        head = " ".join(x for x in (pick(r, "state", "status"), pick(r, "updatedat", "updated", "date", "createdat"), pick(r, "url", "link")) if x)
        out.append((f"{'#' + key + ' ' if key else ''}{title}", i, "\n".join(x for x in (head, pick(r, "body", "description", "text", "content"), talk) if x)[:CHUNK * 2]))
    return out


DEF = (r"^[ \t]{0,8}(?:(?:export|default|public|private|protected|internal|static|async|abstract|final|pub(?:\([^)]*\))?|unsafe|override|virtual|sealed|partial)\s+)*"
       r"(?:(?:def|class|function\*?|fn|interface|struct|enum|trait|impl|module|object|record|type)\s+([A-Za-z_$][\w$]*)|func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)|(?:const|let|var|val)\s+([A-Za-z_$][\w$]*)\s*(?::[^=\n]+)?=\s*(?:async\s*)?(?:\([^)\n]*\)|\w+)\s*(?::[^=\n]+)?=>|([\w-]+)\(\)\s*\{)")
TEST = r"^[ \t]*(?:(?:test|it|describe|specify|context)(?:\.\w+)*\s*\(\s*[\"'`]([^\"'`\n]+)|(?:async\s+)?def\s+(test_\w+)|func\s+(Test\w+)|(?:pub\s+)?(?:async\s+)?fn\s+(\w*test\w*|\w+_(?:works|fails|returns)\w*)|(?:public\s+)?(?:async\s+)?(?:void|Task)\s+(\w+)\s*\(\))"
SCHEMA = r"(?i:^[ \t]*(?:create\s+(?:or\s+replace\s+)?(?:table|view|type|function)\s+(?:if\s+not\s+exists\s+)?([\w.\"`]+))|^[ \t]*(?:message|service|model|input|interface|union|enum|type)\s+(\w+)|^(?:resource|data|variable|output|module)\s+(\"[^{\n]+?)\s*\{|^[ ]{2}[\"']?(/[\w{}/.:-]*)[\"']?:)"
name = lambda *ps: (lambda p, rx=re.compile("|".join(ps), re.I): rx.search(p) is not None)
ext = lambda *es: (lambda p: p.lower().endswith(es))

# Order matters: the first module that claims a path reads it.
MODULES = {
    "tests": ("tests", "source", name(r"(^|/)(tests?|__tests__|spec)/[^/]*.*\.(py|[mc]?[jt]sx?|go|rs|java|kt|rb|cs|php|swift|tftest\.hcl)$", r"[._-](test|spec)\.\w+$", r"(^|/)test_[^/]+\.py$", r"_test\.(go|py|rb)$", r"Tests?\.(java|kt|cs|swift)$"), named(TEST, "test: ")),
    "schemas": ("schema or API definition", "source", name(r"\.(proto|graphqls?|gql|sql|prisma|tf|avsc|xsd)$", r"(openapi|swagger|asyncapi)[^/]*\.(ya?ml|json)$", r"\.schema\.json$"), named(SCHEMA)),
    "dependencies": ("dependency list", "source", name(r"(^|/)(package\.json|pyproject\.toml|requirements[^/]*\.txt|go\.mod|Cargo\.toml|Gemfile|pom\.xml|build\.gradle(\.kts)?|composer\.json|Brewfile|\.tool-versions|tools\.json|[^/]+\.csproj)$"), whole),
    "automation": ("build and schedule files", "source", name(r"(^|/)(\.github/workflows/[^/]+|\.gitlab-ci\.yml|Jenkinsfile|Makefile|Dockerfile[^/]*|(docker-)?compose[^/]*\.ya?ml|crontab|[^/]+\.(plist|service|timer))$"), whole),
    "conversations": ("conversation", "talk", ext(".vtt", ".srt", ".jsonl"), conversation),
    "notebooks": ("notebook", "record", ext(".ipynb"), notebook),
    "office": ("Word or PowerPoint file", "record", ext(".docx", ".pptx"), office),
    "config": ("configuration", "source", ext(".yml", ".yaml", ".toml", ".ini", ".cfg", ".conf", ".properties", ".json", ".hcl"), whole),
    "code": ("code", "source", ext(*(CODE_EXT - {".yml", ".yaml", ".toml", ".json", ".cfg", ".ini", ".sql", ".proto", ".tf", ".css"} | {".mjs", ".cjs", ".mts", ".zsh", ".ps1", ".lua", ".scala", ".ex", ".exs", ".svelte"})), named(DEF)),
    "history": ("commit history", "record", lambda p: False, None),
    "feeds": ("exported records", "record", lambda p: False, feed),
}
WHOLE_REPO = {"history"}
NOISE = re.compile(r"(^|/)(package-lock|pnpm-lock|yarn|composer|Cargo|poetry|uv|Gemfile)[^/]*\.?lock|(^|/)package-lock\.json$|\.min\.\w+$|(^|/)(fixtures?|testdata|__snapshots__)/", re.I)


def files(folder):
    """Paths a module may read: what Git tracks or would track, or a plain walk. Private files never appear."""
    r = git(folder, "ls-files", "-z", "--cached", "--others", "--exclude-standard") if have_git() else None
    if r is not None and r.returncode == 0: ps = [p for p in r.stdout.split("\0") if p]
    else:
        ps = []
        for d, ds, fs in os.walk(folder):
            ds[:] = [x for x in ds if x not in SKIP and not x.startswith(".")]
            ps += [str(PurePosixPath(Path(d).relative_to(folder)) / f) for f in fs]
    return [p for p in ps if not PRIVATE.search(p) and not NOISE.search(p) and not set(PurePosixPath(p).parts[:-1]) & SKIP]


def claim(path):
    if os.path.splitext(path)[1].lower() in DOC_EXT and not re.search(r"requirements[^/]*\.txt$", path): return None
    return next((m for m, v in MODULES.items() if v[2](path)), None)


def text_of(f):
    """Text of any file evidence can point at. Word and PowerPoint are read through their module."""
    if f.suffix.lower() in (".docx", ".pptx"):
        try: return "\n".join(b for _, _, b in office(f.name, f.read_bytes()))
        except (zipfile.BadZipFile, KeyError): return ""
    return f.read_text(encoding="utf8", errors="replace")


def survey(folder):
    """How many files each module would read here, so the person can choose."""
    n = {}
    for p in files(folder):
        m = claim(p)
        if m: n[m] = n.get(m, 0) + 1
    r = git(folder, "rev-list", "--count", "--no-merges", "HEAD") if have_git() else None
    if r is not None and r.returncode == 0: n["history"] = int(r.stdout)
    return n


def commits(folder, limit=5000):
    r = git(folder, "log", "--no-merges", f"-n{limit}", "--name-only", "--format=%x1e%h%x1f%ad%x1f%s%x1f%b%x1f", "--date=short"); out = []
    for c in r.stdout.split("\x1e")[1:]:
        h, d, s, b, fs = (c.split("\x1f") + [""] * 5)[:5]
        out.append((f"commit/{h}", s, 1, f"{d}\n{b.strip()}\n{' '.join(fs.split()[:12])}"[:CHUNK]))
    return out


def split_names(text):
    """So "retry delay" finds retryDelay and RetryDelay."""
    return " ".join(sorted({" ".join(re.findall(r"[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+", w)) for w in re.findall(r"\b\w*[a-z][A-Z]\w*\b", text)}))


class Entries:
    def __init__(self, db):
        self.db = sqlite3.connect(db); self.db.row_factory = sqlite3.Row
        self.db.execute("create virtual table if not exists entries using fts5(id unindexed, source unindexed, module unindexed, title, body, names, line unindexed, tokenize='porter unicode61')")

    def purge(self, source): self.db.execute("delete from entries where source=?", (source,)); self.db.commit()

    def load(self, source, folder, on, feeds=False):
        """Read one workspace again. Returns {module: entries} and the paths that could not be read."""
        self.db.execute("delete from entries where source=?", (source,)); n = {}; bad = []; rows = []
        def put(m, p, items):
            for t, line, body in items: rows.append((f"{source}:{p}", source, m, t[:200], mask(body), split_names(t + "\n" + body), line)); n[m] = n.get(m, 0) + 1
        for p in files(folder) if on else []:
            m = "feeds" if feeds and p.startswith("feeds/") and p.endswith((".json", ".jsonl", ".csv")) else claim(p)
            if m not in on: continue
            f = Path(folder) / p
            try:
                big = m in ("conversations", "feeds", "office")
                if f.is_symlink() or not f.is_file() or f.stat().st_size > MAX * (50 if big else 1): continue
                raw = f.read_bytes()
                if m == "office": put(m, p, MODULES[m][3](p, raw)); continue
                t = raw.decode("utf8", "replace")
                if "\0" in t[:4000] or (m == "code" and len(t) > 5000 and len(t) / (t.count("\n") + 1) > 400): continue
                put(m, p, MODULES[m][3](p, t))
            except (OSError, ValueError, KeyError, AttributeError, zipfile.BadZipFile): bad.append(p)
        if "history" in on:
            for i, s, line, body in commits(folder): put("history", i, [(s, line, body)])
        self.db.executemany("insert into entries values(?,?,?,?,?,?,?)", rows); self.db.commit()
        return n, bad

    def find(self, query, n=3, source=None):
        w = [x.lower() for x in re.findall(r"\w+", query) if len(x) > 1]; stop = set("the a an is are was of to in on for and or how do does what why when where which who can i we it our my be with from this that should did".split())
        w = list(dict.fromkeys(x for x in w if x not in stop)) or w
        if not w: return []
        q = " OR ".join(f'"{x}"' for x in w); out = {}
        for r in self.db.execute("select *, bm25(entries,0,0,0,5,1,2) b from entries where entries match ? order by b limit 60", (q,)):
            hay = f"{r['id']} {r['title']} {r['body']} {r['names']}".lower()
            if source and r["source"] != source: continue
            if sum(x[:max(4, len(x) - 2)] in hay for x in w) < max(1, len(w) * .5) or r["id"] in out: continue
            what, kind = MODULES[r["module"]][:2]; label, why = TRUTH[kind]; ls = r["body"].splitlines()
            best = max(range(len(ls)), key=lambda i: sum(x[:max(4, len(x) - 2)] in ls[i].lower() for x in w)) if ls else 0
            out[r["id"]] = dict(id=r["id"], title=r["title"], section="", line=r["line"], module=r["module"], trust=label, why=why.format(what=what), reasons=[], excerpt=" ".join(" ".join(ls[max(0, best - 1):best + 3]).split())[:320])
            if len(out) == n: break
        return list(out.values())


def stamp(folder, on):
    h = hashlib.sha1(",".join(sorted(on)).encode())
    if set(on) - WHOLE_REPO:
        for p in files(folder):
            try: s = os.stat(os.path.join(folder, p))
            except OSError: continue
            h.update(f"{p}|{s.st_size}|{s.st_mtime_ns}".encode())
    if have_git(): h.update(git(folder, "rev-parse", "HEAD").stdout.encode())
    return h.hexdigest()[:20]

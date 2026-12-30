#!/usr/bin/env python3
"""mem: a shared memory for people and AI models, kept as plain Markdown in one folder.

Models search it and propose additions. Only a person accepts them. Python 3.9+, no dependencies.
"""
import argparse, ipaddress, json, os, subprocess, sys
from pathlib import Path
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from memstore import FOLDERS, KINDS, Memory, Refused

POINTER = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config") / "kb-compass" / "home"     # shared with kb-compass
README = """# Shared memory

- `notes/` what is known, one topic per page. Accepted by a person.
- `inbox/` proposals from people and models, waiting for a decision.
- `sources/` saved copies of outside material. Don't edit these.
- `done/` proposals that were dealt with, and earlier versions of replaced pages.

A fact can carry its evidence, which is checked every time the page is found:

    The limiter allows 60 requests a minute.[^1]

    [^1]: myproject:src/limiter.py "LIMIT = 60"
"""


def memory(a):
    p = a.home or os.environ.get("KB_HOME") or (POINTER.read_text().strip() if POINTER.exists() else None)
    if not p: raise Refused("No memory folder yet. Run `mem.py init ~/knowledge`.")
    return Memory(p)


def show(a, d, lines): print(json.dumps(d, indent=1, default=str) if a.json else "\n".join(lines))


def cmd_init(a):
    r = Path(a.folder).expanduser().resolve(); new = not (r / "notes").is_dir()
    for d in FOLDERS: (r / d).mkdir(parents=True, exist_ok=True)
    if not (r / "README.md").exists(): (r / "README.md").write_text(README)
    if a.default: POINTER.parent.mkdir(parents=True, exist_ok=True); POINTER.write_text(str(r))
    try:
        if subprocess.run(["git", "-C", str(r), "rev-parse", "--is-inside-work-tree"], capture_output=True).returncode: subprocess.run(["git", "-C", str(r), "init", "-q"])
    except OSError: pass
    print(f"{'Memory ready' if new else 'This folder already holds knowledge, and works as shared memory as it is'}: {r}")


def cmd_recall(a):
    rs = memory(a).recall(" ".join(a.query), a.n)
    show(a, rs, [f"[{r['trust']}: {r['why']}] {r['id']}:{r['line']}\n  {r['title']}\n  {r['excerpt']}" + "".join(f"\n  ! {c['claim']} ({c['detail']})" for c in r["changed"]) + "\n" for r in rs] or ["Nothing matched. This isn't in memory yet."])


def cmd_read(a):
    m = memory(a); p = m.page(a.id); t, why, _ = m.trust(p); show(a, {**p, "trust": t, "why": why}, [f"[{t}: {why}]", p["text"]])


def cmd_propose(a):
    r = memory(a).propose(a.title, " ".join(a.text) if a.text else sys.stdin.read(), a.kind, a.by, a.source, a.replaces); show(a, r, [f"Waiting for a decision: {r['id']}"] + [f"  evidence {k}: {v}" for k, v in r["evidence"].items()])


def cmd_waiting(a):
    m = memory(a); out = []
    for p in m.waiting():
        v = m.check(p["text"]); f = p["front"]; out.append(dict(id=p["id"], title=p["title"], kind=f.get("kind", ""), by=f.get("by", ""), source=f.get("from", ""), replaces=f.get("replaces", ""), captured=f.get("captured", ""), evidence=v, text=p["body"].strip()))
    show(a, out, [f"{x['id']}\n  {x['title']}" + "".join(f"\n  {k}: {x[k]}" for k in ("kind", "by", "source", "replaces") if x[k]) + f"\n  evidence: {', '.join(r['status'] for r in x['evidence']) or 'none'}" for x in out] + [f"{len(out)} waiting."])


def cmd_accept(a):
    m = memory(a)
    if a.to and len(a.ids) > 1: raise Refused("--to works with one proposal at a time.")
    for i in a.ids: print(f"Accepted: {m.accept(i, a.to, a.by, a.anyway)}")


def cmd_reject(a):
    m = memory(a)
    for i in a.ids: print(f"Rejected, kept in {m.reject(i, a.why)}")


def cmd_retire(a): print(f"Retired: {memory(a).retire(a.id, a.why)}. It stays on disk and no longer turns up in answers.")


def cmd_check(a):
    m = memory(a); rs = [dict(r, note=p) for p in m.paths("notes") for r in m.check(m.page(p)["text"]) if m.page(p)["front"].get("status") != "retired"]; bad = [r for r in rs if r["status"] in ("changed", "gone", "unreadable")]
    far = sum(r["status"] == "elsewhere" for r in rs)
    show(a, rs, [f"{r['status'].upper()}  {r['note']}\n  Says: {r['claim']}\n  Evidence: {r['evidence']}\n  {r['detail']}" for r in bad] + [f"{len(rs)} facts with evidence, {len(bad)} need attention" + (f", {far} can't be checked on this computer." if far else ".")])
    if bad and a.strict: sys.exit(1)


def cmd_import(a):
    r = memory(a).bring_in(a.folder, a.propose); show(a, r, [f"Brought in {r['added']} file(s)" + (f", {r['already_there']} already there" if r["already_there"] else "") + ("; notes are waiting for a decision." if a.propose else ".")])


def cmd_serve(a):
    from memserve import Server
    m = memory(a); token = ""
    if a.token_file:
        f = Path(a.token_file).expanduser(); token = f.read_text().strip()
        if len(token) < 24: raise Refused("The token should be at least 24 characters.")
        if os.name == "posix" and f.stat().st_mode & 0o077: raise Refused(f"Other users can read {f}. Run `chmod 600 {f}` first.")
    if a.compass and not Path(a.compass).expanduser().is_file(): raise Refused(f"{a.compass} isn't there. Give the full path to kb-compass's kb.py.")
    s = Server(m, not a.read_only, a.name, str(Path(a.compass).expanduser().resolve()) if a.compass else None)
    if a.port is None: return s.stdio()
    try: near = ipaddress.ip_address(a.host).is_loopback
    except ValueError: near = a.host == "localhost"
    if not near and not token: raise Refused("Listening beyond this computer needs --token-file, or anyone on the network could read the memory.")
    s.http(a.host, a.port, token, a.allow_host)


def main():
    ap = argparse.ArgumentParser(description=__doc__); s = ap.add_subparsers(dest="cmd", required=True)
    def add(n, f, hlp):
        p = s.add_parser(n, help=hlp); p.set_defaults(f=f); p.add_argument("--home"); p.add_argument("--json", action="store_true"); return p
    p = add("init", cmd_init, "create a memory folder, or adopt a kb-compass home"); p.add_argument("folder"); p.add_argument("--default", action="store_true", help="remember it as the default, for kb-compass too")
    p = add("recall", cmd_recall, "search"); p.add_argument("query", nargs="+"); p.add_argument("-n", type=int, default=5)
    p = add("read", cmd_read, "print one page"); p.add_argument("id")
    p = add("propose", cmd_propose, "add something for a person to approve"); p.add_argument("title"); p.add_argument("text", nargs="*"); p.add_argument("--kind", choices=KINDS, default="fact"); p.add_argument("--by", default=""); p.add_argument("--source", default=""); p.add_argument("--replaces", default="")
    p = add("waiting", cmd_waiting, "list proposals")
    p = add("accept", cmd_accept, "approve proposals"); p.add_argument("ids", nargs="+"); p.add_argument("--to", help="file name inside notes/"); p.add_argument("--by", default=""); p.add_argument("--anyway", action="store_true", help="accept although evidence doesn't match")
    p = add("reject", cmd_reject, "turn proposals down"); p.add_argument("ids", nargs="+"); p.add_argument("--why", default="")
    p = add("retire", cmd_retire, "stop a page from being used, without deleting it"); p.add_argument("id"); p.add_argument("--why", required=True)
    p = add("check", cmd_check, "check every fact against its source"); p.add_argument("--strict", action="store_true", help="exit 1 if any fail")
    p = add("import", cmd_import, "bring in a prepared pack of notes and sources"); p.add_argument("folder"); p.add_argument("--propose", action="store_true", help="put the notes in the inbox instead")
    p = add("serve", cmd_serve, "serve to AI models over MCP"); p.add_argument("--port", type=int, help="HTTP on this port; without it, stdio"); p.add_argument("--host", default="127.0.0.1"); p.add_argument("--token-file"); p.add_argument("--allow-host", action="append", default=[], help="another host name clients may use"); p.add_argument("--read-only", action="store_true"); p.add_argument("--name", default="", help="recorded as the proposer"); p.add_argument("--compass", help="path to kb-compass's kb.py, to include linked folders")
    a = ap.parse_args()
    try: a.f(a)
    except Refused as e: sys.exit(str(e))


if __name__ == "__main__":
    try: main()
    except BrokenPipeError: os._exit(0)

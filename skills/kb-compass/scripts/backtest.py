#!/usr/bin/env python3
"""Test the ranking against a repo's own past.

Stands at 1 to 4 yearly points in the past, ranks pages using only what was known then, and checks which
pages were corrected in the following year. Read-only. Usage: backtest.py <repo> [--docs docs/] [--json]
"""
import argparse, json, os, random, re, subprocess, sys
from pathlib import PurePosixPath
sys.dont_write_bytecode = True      # leave no __pycache__ in the installed skill
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kbmap as K
from kbdocs import DEFAULT
from kbstore import pct

YES = re.compile(r"\b(outdated|stale|obsolete|no longer|incorrect(ly)?|inaccura\w+|wrong(ly)?|mislead\w*|broken|dead links?|fix(e[sd])?|correct(s|ed|ion|ions)?|deprecated?|out[- ]of[- ]date)\b", re.I)
NO = re.compile(r"\b(typos?|spell\w*|gramm\w+|format\w*|lint\w*|whitespace|prettier|translation)\b", re.I)
YEAR = 365 * K.DAY


def auc(s, y):
    r = pct(s); p = sum(y); n = len(y) - p
    return (sum(a * len(s) + .5 for a, b in zip(r, y) if b) - p * (p + 1) / 2) / p / n


def main():
    ap = argparse.ArgumentParser(description=__doc__); ap.add_argument("repo", nargs="?", default="."); ap.add_argument("--docs", default=""); ap.add_argument("--json", action="store_true")
    a = ap.parse_args(); g = lambda *x: K.git(a.repo, "-c", "core.quotepath=off", *x).stdout
    top = g("rev-parse", "--show-toplevel").strip()
    if not top: sys.exit("Not a git repository.")
    a.repo = top; H = K.history(top); isdoc = lambda p: p.startswith(a.docs) and PurePosixPath(p).suffix.lower() in K.DOC_EXT and not K.match(p, DEFAULT["exclude"]) and not re.search(r"(^|/)(releases?|changelogs?|release-notes)([/._-]|$)", p, re.I)
    if not H: sys.exit("No history to test against.")
    out = []; random.seed(1)
    for k in range(1, 5):
        T = H[-1][0] - k * YEAR
        c = g("rev-list", "-1", f"--before={int(T)}", "HEAD").strip(); c2 = g("rev-list", "-1", f"--before={int(T + YEAR)}", "HEAD").strip()
        if not c: break
        tree = dict((l.split("\t")[1], l.split()[2]) for l in g("ls-tree", "-r", c).splitlines()); alive = set(g("ls-tree", "-r", "--name-only", c2).splitlines())
        tch = K.touch_index(H, T); docs = [p for p in tree if isdoc(p) and p in alive and p in tch]
        if len(docs) < 20: continue
        raw = subprocess.run(["git", "-C", top, "cat-file", "--batch"], input="\n".join(tree[p] for p in docs).encode() + b"\n", capture_output=True).stdout
        tx = {}; i = 0
        for p in docs:
            e = raw.index(b"\n", i); n = int(raw[i:e].split()[2]); tx[p] = raw[e + 1:e + 1 + n].decode("utf8", "replace"); i = e + 2 + n
        A = K.analyse(tx, list(tree)); fixed = set()
        for t, s, ps in H:
            if T < t <= T + YEAR and all(PurePosixPath(p).suffix.lower() in K.DOC_EXT for p in ps) and YES.search(s) and not NO.search(s):
                dd = [p for p in ps if p in tx]
                if len(dd) <= 10: fixed.update(dd)
        y = [p in fixed for p in docs]
        if sum(y) < 5 or all(y): continue
        w, e, r, l, age = (pct(v) for v in ([A[p]["words"] for p in docs], [len(tch[p]) for p in docs], [sum(t > T - YEAR for t in tch[p]) for p in docs], [A[p]["refs"] for p in docs], [T - tch[p][-1] for p in docs]))
        for name, s in {"this ranking": [(a1 + b1 + c1) / 3 * (.5 + .5 * d1) for a1, b1, c1, d1 in zip(w, e, r, l)], "oldest first": age, "longest first": w}.items():
            tie = [random.random() for _ in docs]; o = sorted(range(len(docs)), key=lambda j: (-s[j], tie[j]))[:max(1, len(docs) // 5)]
            out.append(dict(years_ago=k, pages=len(docs), corrected=sum(y), method=name, auc=auc(s, y), found_in_top_20pct=sum(y[j] for j in o) / sum(y)))
    if not out: sys.exit("Not enough history: this needs 20+ pages and 5+ recorded corrections in a year.")
    m = {n: {k: round(sum(r[k] for r in out if r["method"] == n) / sum(r["method"] == n for r in out), 3) for k in ("auc", "found_in_top_20pct")} for n in ("this ranking", "oldest first", "longest first")}
    if a.json: return print(json.dumps(dict(summary=m, detail=out), indent=1))
    print(f"Tested at {len(out) // 3} yearly point(s). Share of later corrections found by reviewing the top 20% of pages (chance is 20%):")
    for n, v in m.items(): print(f"  {n:14} {v['found_in_top_20pct']:.0%}   (AUC {v['auc']:.2f}; 0.5 is chance)")


if __name__ == "__main__": main()

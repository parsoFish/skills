# Scale and setup

| Scale | How | Notes |
|---|---|---|
| One repo | `scan .` | Full history needed; a shallow clone ranks badly |
| Many repos | one `--db`, one `--source` per repo | Each source is ranked against itself |
| Repos plus wikis | add `import` for each export | Same search and queue |
| Company-wide | scheduled scans and exports into one index per audience | See permissions below |

Timed with 100,000 made-up pages of 150 words on a 2-core machine: import 7 s, search 1 s, index 182 MB. Beyond that, or for many people writing at once, move the index to a shared search service.

**Permissions.** The index does not know who may read what. Anyone who can open `kb.db` can read everything in it. Index only what its whole audience may see, and build a separate index for each restricted audience.

## CSV columns
Needs `title` or `path` (or `url`). Everything else is optional, and names are matched loosely:
`views`/`reads`, `inbound links`/`references`, `last updated` or `days`, `last reviewed`, `cycle days`, `versions`/`edits`, `words`, `body`, `type`.
Include `body` to make pages searchable, and `versions` or `words` to make the ranking useful. Slashed dates are day/month/year.

With a Confluence, Notion or SharePoint connector, fetch the pages, write this CSV, then import it. Fetch only spaces the person names. Check a few zero view counts against the wiki before trusting them, since exports can be wrong.

## Config: `.kbmap/config.json`
```json
{"default_cycle_days": 180,
 "cycles": {"docs/pricing/*": 60, "docs/adr/*": 3650},
 "keep": ["docs/evacuation*"],
 "exclude": ["docs/generated/*"]}
```
`cycles` adds to the defaults and is matched first. `keep` and `exclude` replace the default lists. A page can set its own in front matter: `review_cycle_days: 90`, `reviewed: 2026-05-01`, `keep: true`. Default cycles are starting points, not standards.

## Pull requests
`kbmap.py check --since origin/main` fails on broken links in changed docs, or links the change breaks. It also lists docs that mention changed files. That list is advice only: in testing it did not predict corrections.
```yaml
on: pull_request
jobs:
  docs:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: {fetch-depth: 0}
      - run: python3 tools/kbmap.py check --since origin/${{ github.base_ref }}
```
Copy `kbmap.py`, `kbstore.py` and `kbdocs.py` into the repo under `tools/` first.

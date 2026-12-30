# Sources other than documents, and moving in

`kb` means `python3` with the full path to `scripts/kb.py`.

## Input modules

Documents are always read. Everything else is off until the person switches it on for a workspace.

1. Run `kb inputs` to see what each linked workspace holds.
2. Suggest the few that fit what they ask about. Tests and configuration are usually the best value: small, and true by definition.
3. Run `kb inputs --workspace NAME --on tests,config,code`. Use `--off` to undo.

| Module | Reads | Label | Best for |
|---|---|---|---|
| `code` | Functions, classes and the comment above them | `SOURCE` | How does it work |
| `tests` | Each test by name | `SOURCE` | What is it supposed to do |
| `config` | YAML, TOML, JSON, INI | `SOURCE` | What is it set to |
| `schemas` | SQL, OpenAPI, protobuf, GraphQL, Prisma, Terraform | `SOURCE` | What does the data or API look like |
| `dependencies` | Package and tool lists | `SOURCE` | Which version do we use |
| `automation` | CI, Dockerfiles, Makefiles, services, timers | `SOURCE` | When and how does it run |
| `history` | Commit messages, newest 5,000 | `RECORD` | Why and when did it change |
| `notebooks` | Jupyter cells, not outputs | `RECORD` | What did we find |
| `office` | Word and PowerPoint text | `RECORD` | What did we tell people |
| `conversations` | Agent session logs, meeting captions | `TALK` | What was said |
| `feeds` | Exports from any other system | `RECORD` | Tickets, chat, incidents, wiki, CRM |

`find` puts up to three of these after the documents. When they disagree, trust them in this order: `SOURCE`, then a checked note, then `RECORD`, then `TALK`. A `SOURCE` says what is true now, and `RECORD` and `TALK` say why. Say which one the answer rests on.

**Any other system.** Put an export in the home's `feeds/` folder as a JSON list, JSON lines or CSV. It needs a title (or summary, subject, name) and some text (body, description, content). For GitHub issues: `gh issue list --state all --limit 500 --json number,title,body,state,url,updatedAt > feeds/issues.json`. Export again to refresh it.

**Not read:** `.env`, key files and `secrets/` are skipped, lines that look like passwords are hidden, and lock files, minified files and test fixtures are left out. PDFs and images need a text version first. Conversations can hold anything somebody pasted, so ask before switching them on.

## Moving pages in

For a person who wants one managed place instead of many. A page moves in stages, one at a time, and an original is never edited by the script.

| Stage | In charge | Command |
|---|---|---|
| Linked | The original | `kb link` |
| Copied | The original. Drift is reported. | `kb move PAGE` |
| Managed | The page in the home | `kb take-over NOTE` |

1. Run `kb moves` for progress and the most used pages that could go next. Start with those, not with everything: a page nobody asks for can stay linked for good.
2. Check the page is right before moving it, because moving an error makes it look official. Correct the original first.
3. Run `kb move PAGE`. Links to neighbouring files become page ids.
4. Add evidence footnotes to facts that could change, then `kb verify`.
5. If `kb moves` later says the original changed, run `kb move PAGE --refresh`. It refuses when the copy has edits of its own; merge those by hand.
6. When the person is happy with the copy and everyone who edits the original agrees, run `kb take-over NOTE`. It prints a pointer to put in the original. Offer to make that edit, and make it only after a yes.

Never move code, tests, configuration or schemas. They are the truth the notes point at. Never move a page that lives beside the code on purpose, such as a README that ships with it, or one that somebody else owns.

The kb-memory skill, if installed, serves the same folder to other AI tools and handles their proposals.

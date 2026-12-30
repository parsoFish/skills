# Personal knowledge home

`kb` here means `python3` followed by the full path to this skill's `scripts/kb.py`. Commands use the remembered home; for a home somewhere else, set `KB_HOME=path/to/home`.

The idea: knowledge stays in the workspaces where it was made, and one small home folder holds what has no other place. Knowledge bases die from upkeep, so nothing here depends on the person filing things or remembering to run a cleanup.

## First time

1. `kb init ~/knowledge` (ask where if they have a preference). This makes the folder, starts Git history there, and remembers the location in `~/.config/kb-compass/home`.
2. `kb discover path/to/code`, show the list, and ask which to include. Link only what they choose: everything linked becomes searchable in one place.
3. `kb link path/one path/two`. Linked folders are read where they are and never changed. An existing LLM wiki or Obsidian vault is just another folder to link.
4. Ask one real question they'd want answered, and answer it with `kb find`. That shows whether the right folders are linked.

In a session without access to their computer, the home folder isn't there. Say so. Don't start a second home.

## Capture

"Remember this", "note that", or a decision worth keeping: `kb add "the text" --source "where it came from"`. Do it in one step, in their words, without asking where to file it. It is searchable at once. Don't capture things they didn't ask to keep; offer in one line at most.

`kb save path/to/file` keeps a copy of an outside source.

## Answer

`kb find "the question" --json`, open the file at the line, then answer and name the page. Labels:

| Label | Meaning | What to do |
|---|---|---|
| `BACKED` | Quoted evidence is still in the source | Answer from it |
| `CHANGED` | A fact no longer matches its source | Read the source, answer from that, offer to fix the note |
| `UNSOURCED` | A note with no checkable evidence | Answer, and say it's their note |
| `UNSORTED` | A quick capture | Treat as a thought, not a fact |
| `COPY` | Moved in, the original is still in charge | Answer from it |
| `SOURCE`, `RECORD`, `TALK` | From code, history or conversations | See [inputs.md](inputs.md) |
| Others | From a linked workspace | As in SKILL.md |

`BACKED` means the evidence is still there. It doesn't prove the claim, so read the evidence when the answer matters.

If answering took real work across several files, offer to keep the result as a note. This is how the home fills up: from questions that were actually asked, not from summarising everything in advance.

## Write a note

Write to `notes/topic.md` in the home. One topic per page. Search first and extend an existing note over making a near-copy.

```markdown
# Crawl politeness

Scrapy runs 16 requests at once by default.[^1]
I prefer 4 for client sites, after the March block.

[^1]: scrapy:scrapy/settings/default_settings.py "CONCURRENT_REQUESTS = 16"
```

- Format: `[^n]: workspace:path "exact words"`. Leave out `workspace:` for files in the home. Quote one distinctive line, copied exactly.
- Put evidence on facts that could change. Opinions and preferences need none; write them as theirs.
- Keep disagreements visible. If a source contradicts the note, show both and ask, since choosing silently is how these wikis go wrong.
- Run `kb verify notes/topic.md` after writing. Every quote must come back `BACKED`.
- Use `[[other-note]]` for links.

## Upkeep: a few minutes, on request

`kb brief` returns at most three things. Work through them with the person:

1. **Facts that no longer match.** Read the source, propose the correction, edit once they agree. `moved` items only need a new path.
2. **Captures to sort.** Propose a note for each, or suggest dropping it. Then `kb done inbox/capture.md`, which moves it to `done/`.
3. **One page worth checking.** Compare it with reality, then `kb review path/to/page.md --verdict fixed`.

If they stop after one, that's fine. Offer to commit the home to Git afterwards.

`kb page` makes one local HTML page to browse and filter everything. `kb queue`, `kb stats` and `kb report` also work across all linked workspaces.

## Start-of-session reminder (Claude Code, optional)

This tells each new session the knowledge base exists. Offer it, and add it to `~/.claude/settings.json` only if they agree, merging with any hooks already there:

```json
{"hooks": {"SessionStart": [{"hooks": [{"type": "command", "command": "python3 /full/path/to/kb-compass/scripts/kb.py brief --hook"}]}]}}
```

## Limits to be open about
- One person, one computer. Sync the home with Git or a synced folder, and link workspaces again on the other machine.
- Search matches words, not meaning. Try other terms before saying something isn't there.
- PDFs and images aren't searchable. Code and other sources are, once [switched on](inputs.md).
- `add` blocks text that looks like a password or key, but it can miss some.

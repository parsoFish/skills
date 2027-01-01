---
name: kb-compass
description: Ties each fact in a knowledge base to the exact words that prove it, so a later change to the source shows. Use when asked to record a fact, an answer or a decision in the notes, the docs or a knowledge base.
license: MIT
---

# KB Compass

Keep each fact in a knowledge base tied to the exact words that prove it.

The knowledge base is the repository's documents, or the folder the user names. Run the script from
its root; `SKILL_DIR` is this skill's folder.

## 1. Find the page

Run `node SKILL_DIR/scripts/kb.mjs find "the topic"`, and once more in other words if the results
look weak. Extend the page that covers the topic; start a new one, beside the others, only when none
does. A result labelled `CHANGED` no longer matches its source: settle that fact while you are there.

## 2. Tie the facts

Give every fact that could change a footnote that quotes the source that decides it: the code or the
configuration rather than another page about it, and the setting in force rather than a fallback.

```markdown
Uploads stop at 20 MB.[^1] We chose that after the March outage.

[^1]: config/upload.yml "max_size_mb: 20"
```

- Copy the words exactly, from one place, long enough to appear once and to hold the value.
- A decision or an opinion gets no footnote: write who decided and why, in the user's words.
- A fact no source settles gets no footnote either: report it as unproven.
- When a source contradicts a fact the user asked to record, write neither until they choose.
- For a source outside the root, `node SKILL_DIR/scripts/kb.mjs --help` shows how to name its folder.

## 3. Check

Run `node SKILL_DIR/scripts/kb.mjs check`, with a page's path to check that page only, until every
fact you touched is backed. For each line it prints:

- `CHANGED`: read the source. Same meaning in new words: update the quote. New meaning: the fact is
  out of date.
- `MOVED`: point the footnote at the new path.
- `GONE`: look for what replaced the source; if nothing did, the fact is unproven.
- `UNREADABLE`: rewrite the footnote in the form above.

Reply with each fact recorded, any old value it replaced, and each one left unproven. Say that
`check` finds the next change, and give the command.

## When not to use

- A question the code or a page answers, with nothing to write down: read it and answer.
- Writing a README, a guide or a reference from scratch: write it as ordinary documentation.
- Reviewing old notes that quote no source: read each against the code and correct it.
- Fixing a typo, a link or the layout of a page: edit the page.
- Documenting how a system is built: use the `architecture` skill where it is installed.

---
name: architecture
description: Writes architecture documentation for a JavaScript or TypeScript repository from facts extracted from its code. Use when the user asks for architecture docs, or whether the code has drifted from them. Not for explaining how the code works.
license: MIT
---

# Architecture

Document the current-state architecture of the JavaScript or TypeScript repository in the working directory from facts a bundled script extracts from its code.

Work from the repository root. `SKILL_DIR` is this skill's folder.

1. Run `node SKILL_DIR/scripts/arch.mjs .` before anything else, whatever the request: generated files already in the repository describe the code as it was at an earlier run. It writes what it finds under `docs/architecture/` and checks the code's imports against the declared model there, `model.md`. `--help` covers the rest.
2. If the request is only whether the architecture drifted, that run was the check. Report its `drift:` lines: the verdict and every edge, each with its direction and which side has it, the code or the model. Stop there.
3. Otherwise write `docs/architecture/overview.md` from the generated files and from the source files you open, with these sections and no others:
   - **Components**: each one in `components.md` and what the files of it that you opened do. One you did not open is listed with its edges only: a name is not evidence.
   - **Cycles**: every import cycle, with its components.
   - **Dependencies**: each one in `deps.md` and what its import site uses it for. One with no import found is reported in those words: it is neither used nor proven unused.
   - One section for each other thing the request names, from the files that hold it.
   - **Open questions**: a `GAP:` line for each thing a reader needs and no file shows (purpose, deployment, ownership, the reason behind a choice), never a guess.

## When not to use

- A question about the code, or about how one part fits in, asked in conversation: read and answer.
- Recording or weighing a decision (an ADR, a choice between designs): write it directly. This skill reports what the code is, not what it should be.
- A system that is not built yet, or a rebuild: there is no code to extract from, so design it without this skill.
- A README, an API reference or a runbook: write it as ordinary documentation. Nothing here extracts it.
- A repository with no JavaScript or TypeScript: the script reads nothing else, so document it without this skill.

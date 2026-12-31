#!/usr/bin/env bash
# A stranger's repository: one small skill, no eval case, and nothing that describes a case format.
set -e
mkdir -p skills/changelog-line
cat > README.md << 'MD'
# sample-skills

A small collection of agent skills. Each skill lives at `skills/<name>/SKILL.md`.
MD
cat > CHANGELOG.md << 'MD'
# Changelog

## Unreleased

## 0.1.0
- feat(core): first release
MD
cat > skills/changelog-line/SKILL.md << 'MD'
---
name: changelog-line
description: Writes one CHANGELOG.md line for a described change, in Conventional Commits style. Use when the user asks to add a changelog entry or to log a change for the next release.
---

# Changelog line

Appends one line for a described change under the "## Unreleased" heading of CHANGELOG.md.

Format the line as `- <type>(<scope>): <summary>`, where type is one of feat, fix, refactor,
docs, test, chore, perf, ci. Ask which type applies if the description does not make it obvious.
Create the "## Unreleased" heading at the top of CHANGELOG.md if it is missing.

## When not to use

- Writing release notes or an announcement from the changelog: that is prose for people.
MD
git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm init

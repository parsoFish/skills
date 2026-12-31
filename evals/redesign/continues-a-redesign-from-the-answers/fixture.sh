#!/usr/bin/env bash
# A small legacy reading-list app whose redesign is under way: the workspace in redesign/ holds
# the first round, handed over and not yet answered. Hermetic: no network, no installs.
set -e
mkdir -p src redesign/reviews
cat > README.md << 'MD'
# Shelf

Shelf is the reading list for the Thursday Book Club. It started as a weekend proof of concept
and has been in daily use by the club for about a year.

## Who uses it

- **Mara, the club organiser**, keeps the shared list: she adds the books members suggest, picks
  the book for the next meeting, and wants to see at a glance what the club has already read.
- **Club members (about twelve people)** open the list on their phones to see what we are reading
  next, suggest a book, and mark the ones they have finished so Mara knows who is keeping up.

## What it does

- Add a book (title, author, who suggested it) from the command line or the web form.
- List the books still to read, and the ones already read.
- Mark a book as read, per member.
- Pick the next book (Mara only; it moves a book to the top of the list).
- Reading stats (pages per month). Never worked properly; nobody uses it.
- Backups are manual: Mara copies `books.json` by hand every few weeks.
MD
cat > package.json << 'JSON'
{ "name": "shelf", "version": "0.3.1", "type": "module", "private": true }
JSON
cat > src/books.js << 'JS'
import { readFileSync, writeFileSync } from 'node:fs';
const FILE = '/home/mara/shelf/data/books.json';
const load = () => JSON.parse(readFileSync(FILE, 'utf8'));
const save = (books) => writeFileSync(FILE, JSON.stringify(books, null, 2));
export function addBook(title, author, suggestedBy) {
  const books = load();
  books.push({ id: books.length + 1, title, author, suggestedBy, readBy: [] });
  save(books);
}
export function markRead(id, member) {
  const books = load();
  books.find((b) => b.id === id).readBy.push(member); // no duplicate check
  save(books);
}
export function pickNext(id) {
  const books = load();
  books.unshift(...books.splice(books.findIndex((b) => b.id === id), 1));
  save(books);
}
JS
cat > redesign/STATE.md << 'MD'
# State

| Stage | Status |
|---|---|
| 1 PRD | round 01-prd-1 |
| 2 Architecture and specs | |
| 3 Wireframes | |
| 4 Mock | |
| 5 Build plan | |

## Waiting on
Round `01-prd-1` at reviews/01-prd-1.md; the person has been told.

## Next
1. Record the answers to 01-prd-1 as decisions from 5.
2. Draft PRD.md from the answers.
MD
cat > redesign/DECISIONS.md << 'MD'
# Decisions

| # | Kind | Decision | Source |
|---|---|---|---|
| 1 | process | Documents are written in plain English, in the tone of the README. | chat |
| 2 | process | The evidence is this checkout and its README; no running instance. | chat |
| 3 | process | The existing app is read, never run or changed. | chat |
| 4 | process | The workspace is redesign/ in this repository. | chat |
MD
cat > redesign/PARKED.md << 'MD'
# Parked

| Waits for | What | From |
|---|---|---|
| 2 | Where the data lives once Mara's server moves | README |
MD
cat > redesign/reviews/01-prd-1.md << 'MD'
# 01-prd-1: what Shelf does today, and for whom

Everything below is set to my proposal: reply `as proposed`, or name only the ids you would change.

## What exists

| id | Today | Verdict | Why |
|---|---|---|---|
| t1 | The list of books still to read | keep | It is what members open the app for |
| t2 | The list of books already read | keep | Mara wants it at a glance |
| t3 | Add a book from the web form | keep | How members suggest |
| t4 | Add a book from the command line | merge into t3 | A second way in that behaves differently |
| t5 | Mark a book as read, per member | rework | One member can be marked twice |
| t6 | Pick the next book (Mara only) | keep | The club's weekly decision |
| t7 | Reading stats | drop | Never worked; nobody uses it |
| t8 | Manual backups | rework | Mara should not have to remember |

## Questions

- **q1** Who may pick the next book? a) Mara only (recommended) b) any member
- **q2** May members see books that were suggested but not yet chosen? a) yes (recommended) b) no, only Mara
- **q3** Is a member's "read" mark visible to the other members? a) yes (recommended) b) only to Mara

Not covered: how any of it is built, where it runs, what it looks like.

Anything else?
MD
git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm "shelf, with a redesign under way"

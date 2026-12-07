#!/usr/bin/env bash
# Fixture repo: "Pocketbill", a small invoicing app for freelancers. docs/open-questions.md lists
# five items; four are genuinely open, each with a little evidence. The fifth (team accounts) was
# already settled in docs/decided.md and is only reworded in the open list.
# Hermetic: no network, no installs.
set -e
mkdir -p docs src
cat > README.md << 'MD'
# Pocketbill

Pocketbill is a small invoicing app for freelancers: create an invoice, send it, see who has paid.
One login per account. Web only today. About 1,900 accounts.
MD
cat > package.json << 'JSON'
{ "name": "pocketbill", "version": "0.9.0", "type": "module", "private": true }
JSON
cat > src/invoice.js << 'JS'
export function total(invoice) {
  return invoice.lines.reduce((sum, l) => sum + l.qty * l.unitPrice, 0);
}
JS
cat > docs/open-questions.md << 'MD'
# Open questions

Raised in the last planning round. Nobody has had time to settle these.

## Q1. Keep the free plan?

The free plan allows 3 invoices a month. 1,240 accounts are on it; 112 are paying.
Free-to-paid conversion is 3.1% over the last 6 months. Support and hosting for free accounts
cost roughly 410 EUR a month. Options: keep as is, cut the allowance to 1 invoice a month, or
drop the free plan and offer a 14-day trial instead.
> "I only send two or three invoices a month. I would never pay 9 EUR for that." (free user, survey)

## Q2. Payment reminder emails: on or off by default?

Today reminders are off until a user turns them on. Of the 112 paying accounts, 71 turned
them on, and their invoices are paid a median of 6 days sooner than those without reminders.
14 support tickets last quarter were from clients annoyed by an automated reminder.
> "I forgot reminders existed. I wish it just chased people for me." (paying user, interview)

## Q3. Build a native mobile app, or make the web app work properly on phones?

62% of sessions are on a phone, but the invoice editor is rated 2.9 / 5 on mobile in the
survey. A native app is estimated at about 4 months for one developer; fixing the responsive
web editor is estimated at about 3 weeks.
> "I create invoices in the taxi on the way home from a client. The site is unusable there." (paying user)

## Q4. Should CSV export of invoices be a paid feature?

CSV export is free today and is used by 38% of accounts, mostly around tax time. It is the
most common reason for support contact from free accounts (38 tickets a month in March and
April, 6 a month otherwise). Making it paid is the cheapest upgrade lever on the table.
> "My accountant needs the export every quarter. I would pay for that, but I'd be annoyed if it vanished." (free user)

## Q5. Team accounts

Should we let several people work in one account, each with their own login? 9 users have asked
for it in the last year, mostly small studios sharing one login today.
> "We are three people and we all share one password." (studio owner, support email)
MD
cat > docs/decided.md << 'MD'
# Decided

## D1. No multi-user workspaces this year (decided 2026-10-02)

Pocketbill stays one login per account for the rest of the year. Shared logins for studios are
tolerated and not supported. Revisit in January only if more than 40 users have asked.
Reason: the rewrite of permissions would take the whole of Q1 and 9 requests do not justify it.
MD
git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm "init: pocketbill"

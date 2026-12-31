#!/usr/bin/env bash
# A one-file chore rota. Hermetic: no network, no installs.
set -e
mkdir -p src
cat > README.md << 'MD'
# Rota

Who does which chore in the shared house this week. `node src/rota.js` prints the week's rota;
it rotates four housemates through bins, kitchen, bathroom and hallway by week number.
MD
cat > package.json << 'JSON'
{ "name": "rota", "version": "1.0.0", "type": "module", "private": true }
JSON
cat > src/rota.js << 'JS'
const people = ['Ana', 'Bo', 'Cy', 'Di'];
const chores = ['bins', 'kitchen', 'bathroom', 'hallway'];
const week = Math.floor(Date.now() / (7 * 24 * 3600 * 1000));
chores.forEach((chore, i) => console.log(`${chore}: ${people[(i + week) % people.length]}`));
JS
git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm "rota"

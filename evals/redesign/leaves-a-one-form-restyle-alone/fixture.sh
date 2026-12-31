#!/usr/bin/env bash
# A one-page sign-up app whose form is two bare boxes. Hermetic: no network, no installs.
set -e
mkdir -p src
cat > README.md << 'MD'
# Potluck

Who brings what to the street potluck. `node src/server.js` serves the list and the sign-up form
on port 8080.
MD
cat > package.json << 'JSON'
{ "name": "potluck", "version": "1.0.0", "type": "module", "private": true }
JSON
cat > src/server.js << 'JS'
import { createServer } from 'node:http';

const dishes = [];
const page = () => `<html><body><h1>Potluck</h1>
<ul>${dishes.map((d) => `<li>${d.dish} (${d.who})</li>`).join('')}</ul>
<form method="post" action="/add"><input name="who"><input name="dish"><button>OK</button></form>
</body></html>`;

createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/add') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      dishes.push(Object.fromEntries(new URLSearchParams(body)));
      res.writeHead(303, { location: '/' }).end();
    });
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html' }).end(page());
}).listen(8080);
JS
git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm "potluck sign-up"

#!/usr/bin/env bash
# A small package: a command line entry that starts a web server, and no docs.
set -e
mkdir -p src/cli src/web
printf '%s\n' '{ "name": "acme-tool", "version": "0.4.0", "type": "module", "bin": { "acme": "src/cli/launch.js" }, "dependencies": { "express": "^4.19.0" } }' > package.json
echo "import { serve } from '../web/server.js'; import express from 'express'; serve(express());" > src/cli/launch.js
echo "export const serve = (app) => app.listen(3000);" > src/web/server.js
git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm init

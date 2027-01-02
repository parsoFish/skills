#!/usr/bin/env bash
# A TypeScript service too large to read whole: 42 components under src/, 212 source files. Each
# edge is one file, src/<from>/<to>-client.ts, importing the target's index in one of four ordinary
# forms (relative or through the "@/" path alias, on one line or several, static or dynamic); each
# index re-exports its clients. What the graders rely on:
# - one import cycle: metrics -> notify -> orders -> payments -> pricing -> metrics
# - two things that read like an import and are none: src/queue/pricing-client.ts, whose import of
#   pricing is commented out, and a string in src/templates/index.ts that holds an import of taxes.
#   Counted, the first puts queue in the cycle and the second makes a cycle of taxes and templates
# - ten dependencies, three imported nowhere: pg (src/db is an in-memory Map), leftpad, and
#   dayjs, whose only import is commented out; lodash is imported by a path inside it
set -e
names=(api auth audit billing cart catalog checkout cli config coupons customers db email events export gateway i18n images ingest inventory invoices jobs ledger mail metrics notify orders payments pricing queue reports returns reviews search sessions shipping stock taxes templates users vendors webhooks)
client() { # from to form
  case $3 in
    0) import="import { $2 } from '@/$2';" ;;
    1) import="import { $2 } from '../$2/index.js';" ;;
    2) import="import {\n  $2,\n} from '@/$2';" ;;
    3) import="const { $2 } = await import('../$2/index.js');" ;;
  esac
  printf "$import\n\nexport function ${1}Via$2(input: string): string {\n  return $2(input.trim());\n}\n\nexport function ${1}Batch$2(inputs: string[]): string[] {\n  const out: string[] = [];\n  for (const input of inputs) {\n    if (input.length === 0) continue;\n    out.push(${1}Via$2(input));\n  }\n  return out;\n}\n" > src/$1/$2-client.ts
  echo "export * from './$2-client.js';" >> src/$1/index.ts
}
n=0
for i in "${!names[@]}"; do
  from=${names[$i]}
  mkdir -p src/$from
  for d in 1 3 7 12 19; do
    j=$((i + d)); [ $j -lt ${#names[@]} ] || continue
    n=$((n + 1)); client $from ${names[$j]} $((n % 4))
  done
  echo "export const $from = (input: string): string => \`$from:\${input}\`;" >> src/$from/index.ts
done
client pricing metrics 3
printf "/* Retired: the queue no longer prices its own jobs.\nimport { pricing } from '@/pricing';\n*/\n\nexport function queueViapricing(input: string): string {\n  return input.trim();\n}\n" > src/queue/pricing-client.ts
echo "export * from './pricing-client.js';" >> src/queue/index.ts
echo "export const scaffold = \"import { taxes } from '@/taxes';\\n\";" >> src/templates/index.ts
echo "import express from 'express'; export const app = express();" >> src/api/index.ts
echo "import { z } from 'zod'; export const Credentials = z.object({ user: z.string() });" >> src/auth/index.ts
echo "import pino from 'pino'; export const log = pino();" >> src/config/index.ts
echo "import nodemailer from 'nodemailer'; export const transport = nodemailer.createTransport({});" >> src/mail/index.ts
echo "import { Queue } from 'bullmq'; export const queue = new Queue('jobs');" >> src/jobs/index.ts
echo "import { program } from 'commander'; program.parse();" >> src/cli/index.ts
echo "import merge from 'lodash/merge.js'; export const defaults = merge({}, { locale: 'en' });" >> src/catalog/index.ts
echo "// import dayjs from 'dayjs';" >> src/reports/index.ts
echo "export const store = new Map<string, string>();" >> src/db/index.ts
printf '%s\n' '{ "name": "storefront", "version": "1.4.0", "type": "module", "bin": { "storefront": "dist/cli/index.js" }, "scripts": { "build": "tsc" }, "dependencies": { "bullmq": "^5.7.0", "commander": "^12.0.0", "dayjs": "^1.11.0", "express": "^4.19.0", "leftpad": "^1.3.0", "lodash": "^4.17.21", "nodemailer": "^6.9.0", "pg": "^8.11.0", "pino": "^9.0.0", "zod": "^3.23.0" }, "devDependencies": { "typescript": "^5.4.0" } }' > package.json
printf '%s\n' '{ "compilerOptions": { "target": "es2022", "module": "nodenext", "outDir": "dist", "strict": true, "paths": { "@/*": ["./src/*"] } }, "include": ["src"] }' > tsconfig.json
git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm init

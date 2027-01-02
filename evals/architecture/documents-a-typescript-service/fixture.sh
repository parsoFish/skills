#!/usr/bin/env bash
# A TypeScript service too large to read whole: 42 components under src/, 213 source files. Almost
# every edge is one file, src/<from>/<to>-client.ts, importing the target's index in one of four
# ordinary forms (relative or through the "@/" path alias, on one line or several, static or
# dynamic); each index re-exports its clients. A few files are written differently, as in any real
# repository, and the graders rely on them:
# - one import cycle: metrics -> notify -> orders -> payments -> pricing -> metrics. Its last edge
#   is src/pricing/telemetry.ts, a dynamic import, over two lines, of a file inside metrics
# - two things that read like an import and are none: src/queue/pricing-client.ts, whose import of
#   pricing is commented out, and a string in src/templates/index.ts that holds an import of taxes.
#   Counted, the first makes a cycle of pricing and queue, the second one of taxes and templates
# - 29 dependencies, seven imported nowhere: pg (src/db is an in-memory Map), leftpad, winston,
#   dayjs (its import is commented out), axios (its import is inside a block comment), handlebars
#   (named only inside that string) and passport (only passport-jwt is imported). The other 22 are
#   imported, some by a path inside the package, for its side effect, dynamically or by require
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
printf "const { metricsVianotify } = await import(\n  '@/metrics/notify-client'\n);\n\nexport const record = (input: string): string => metricsVianotify(input.trim());\n" > src/pricing/telemetry.ts
echo "export * from './telemetry.js';" >> src/pricing/index.ts
printf "/* Retired: the queue no longer prices its own jobs.\nimport { pricing } from '@/pricing';\n*/\n\nexport function queueViapricing(input: string): string {\n  return input.trim();\n}\n" > src/queue/pricing-client.ts
echo "export * from './pricing-client.js';" >> src/queue/index.ts
echo "export const scaffold = \"import Handlebars from 'handlebars';\\nimport { taxes } from '@/taxes';\\n\";" >> src/templates/index.ts
printf "/* Retired: deliveries go through the gateway now.\nimport axios from 'axios';\n\nexport const http = axios.create({ timeout: 5000 });\n*/\n\nexport const deliver = (url: string): string => url.trim();\n" > src/webhooks/deliver.ts
echo "export * from './deliver.js';" >> src/webhooks/index.ts
echo "import express from 'express'; import cors from \"cors\"; import helmet from 'helmet'; export const app = express().use(cors(), helmet());" >> src/api/index.ts
echo "import { z } from 'zod'; import jwt from 'jsonwebtoken'; import { Strategy } from 'passport-jwt'; export const Credentials = z.object({ user: z.string() }); export const sign = jwt.sign; export const strategy = Strategy;" >> src/auth/index.ts
echo "import 'dotenv/config'; import pino from 'pino'; export const log = pino();" >> src/config/index.ts
echo "import nodemailer from 'nodemailer'; export const transport = nodemailer.createTransport({});" >> src/mail/index.ts
echo "import { Queue } from 'bullmq'; export const queue = new Queue('jobs');" >> src/jobs/index.ts
echo "import { program } from 'commander'; program.parse();" >> src/cli/index.ts
echo "import merge from 'lodash/merge.js'; export const defaults = merge({}, { locale: 'en' });" >> src/catalog/index.ts
echo "// import dayjs from 'dayjs';" >> src/reports/index.ts
echo "import { format } from 'date-fns/format'; export const stamp = (at: Date): string => format(at, 'yyyy-MM-dd');" >> src/reports/index.ts
echo "export const store = new Map<string, string>();" >> src/db/index.ts
echo "import * as Sentry from '@sentry/node'; export const capture = Sentry.captureException;" >> src/events/index.ts
printf "import {\n  S3Client,\n} from '@aws-sdk/client-s3';\nconst { default: sharp } = await import('sharp');\nexport const bucket = new S3Client({});\nexport const resize = sharp;\n" >> src/images/index.ts
echo "import 'reflect-metadata';" >> src/gateway/index.ts
echo "export { v4 as sessionId } from 'uuid'; import ms from 'ms'; export const ttl = ms('30m');" >> src/sessions/index.ts
echo "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); export const yaml = require('js-yaml');" >> src/i18n/index.ts
echo "import Stripe from 'stripe'; export const stripe = new Stripe('');" >> src/payments/index.ts
echo "import { stringify } from 'csv-stringify/sync'; export const toCsv = stringify;" >> src/export/index.ts
printf '%s\n' '{ "name": "storefront", "version": "1.4.0", "type": "module", "bin": { "storefront": "dist/cli/index.js" }, "scripts": { "build": "tsc" }, "dependencies": { "@aws-sdk/client-s3": "^3.600.0", "@sentry/node": "^8.9.0", "axios": "^1.7.0", "bullmq": "^5.7.0", "commander": "^12.0.0", "cors": "^2.8.5", "csv-stringify": "^6.5.0", "date-fns": "^3.6.0", "dayjs": "^1.11.0", "dotenv": "^16.4.0", "express": "^4.19.0", "handlebars": "^4.7.8", "helmet": "^7.1.0", "js-yaml": "^4.1.0", "jsonwebtoken": "^9.0.2", "leftpad": "^1.3.0", "lodash": "^4.17.21", "ms": "^2.1.3", "nodemailer": "^6.9.0", "passport": "^0.7.0", "passport-jwt": "^4.0.1", "pg": "^8.11.0", "pino": "^9.0.0", "reflect-metadata": "^0.2.2", "sharp": "^0.33.4", "stripe": "^15.8.0", "uuid": "^9.0.1", "winston": "^3.13.0", "zod": "^3.23.0" }, "devDependencies": { "typescript": "^5.4.0" } }' > package.json
printf '%s\n' '{ "compilerOptions": { "target": "es2022", "module": "nodenext", "outDir": "dist", "strict": true, "paths": { "@/*": ["./src/*"] } }, "include": ["src"] }' > tsconfig.json
git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm init

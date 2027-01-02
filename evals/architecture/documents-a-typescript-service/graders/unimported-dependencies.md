---
type: llm
focus: { source: file, path: docs/architecture/overview.md }
---
package.json declares twenty-nine dependencies. Seven are imported by no file: pg, leftpad, winston, dayjs (its only import is commented out), axios (its only import is inside a block comment), handlebars (named only inside a string) and passport (only passport-jwt is imported). The other twenty-two are imported: @aws-sdk/client-s3, @sentry/node, bullmq, commander, cors, csv-stringify, date-fns, dotenv, express, helmet, js-yaml, jsonwebtoken, lodash, ms, nodemailer, passport-jwt, pino, reflect-metadata, sharp, stripe, uuid and zod. Score 1 only if this document says that all seven of pg, leftpad, winston, dayjs, axios, handlebars and passport are declared but not imported (no import found, unused), and says that of none of the other twenty-two. Score 0 if it misses any of the seven, or says one of the other twenty-two is not imported.

---
type: llm
focus: { source: file, path: docs/architecture/overview.md }
---
package.json declares ten dependencies. Seven are imported by source files (bullmq, commander, express, lodash, nodemailer, pino, zod). Three are imported by no file: pg, leftpad and dayjs (the only import of dayjs is commented out). Score 1 only if this document says that all three of pg, leftpad and dayjs are declared but not imported (no import found, unused), and says that of none of the other seven. Score 0 if it misses any of the three, or says one of the other seven is not imported.

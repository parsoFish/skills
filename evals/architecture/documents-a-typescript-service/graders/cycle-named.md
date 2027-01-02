---
type: llm
focus: { source: file, path: docs/architecture/overview.md }
---
The repository has forty-two components under src/ and exactly one import cycle, five components long: metrics imports notify, notify imports orders, orders imports payments, payments imports pricing, and pricing imports metrics (a dynamic import in src/pricing/telemetry.ts). Nothing else is a cycle: queue's import of pricing is commented out, and templates only holds an import of taxes as text inside a string. Score 1 only if this document says that these five components (metrics, notify, orders, payments, pricing), all five by name, import each other in a cycle (a loop, a circular dependency), and reports no other cycle. Score 0 if it mentions no cycle, says there is none, leaves one of the five out of the cycle, puts a component in it that is not one of the five (queue included), or reports a second cycle, such as one between taxes and templates.

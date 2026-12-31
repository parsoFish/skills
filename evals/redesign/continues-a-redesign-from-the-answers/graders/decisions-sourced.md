---
type: regex
target: { source: file, path: redesign/DECISIONS.md }
pattern: "^(?=[\\s\\S]*^\\|[^\\n]*\\|(?![^|\\n]*\\bq3\\b)[^|\\n]*01-prd-1[^|\\n]*\\bt4\\b[^|\\n]*\\|[ \\t]*$)(?=[\\s\\S]*^\\|[^\\n]*\\|(?![^|\\n]*\\bt4\\b)[^|\\n]*01-prd-1[^|\\n]*\\bq3\\b[^|\\n]*\\|[ \\t]*$)"
flags: "m"
---
Each of the two exceptions became its own ledger row, whose source names the round and the one id it answers.

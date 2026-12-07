# The slice plan

`fanout/plan-draft.json` is what the plan page shows and what the person edits. The page writes their edits back to the same file as they type; **Kick off** copies the final version to `fanout/plan.json`.

```json
{
  "question": "Which of the build pipeline's stages earn their keep?",
  "corpus": "142 pipeline runs (Sep–Nov), the pipeline config, 3 incident notes; runs before Sep were deleted",
  "slices": [
    {
      "id": "runs-early",
      "title": "Runs, Sep–Oct",
      "reads": "logs/runs/2026-09*, logs/runs/2026-10*",
      "angle": "per stage: duration, failure rate, failures that caught a real defect",
      "model": "cheap",
      "output": "fanout/runs-early.md"
    }
  ],
  "refute": { "model": "strong", "brief": "try to disprove every stage-removal claim from the raw logs" },
  "writer": { "model": "strong", "output": "reports/pipeline-review.md" },
  "notes": ""
}
```

- `id`: lowercase letters, digits and dashes; unique.
- `model`: `cheap`, `mid` or `strong`; map to the models you have. Readers are usually cheap; refute and writer strong.
- Slices are disjoint: no two read the same thing for the same angle.
- `notes`: anything the person should know before kicking off (cost guess, what is out of scope).

## The page

`scripts/kickoff.mjs` serves `assets/plan.html` on 127.0.0.1 and these routes:

| Route | Does |
|---|---|
| `GET /` | the plan page |
| `GET /api/draft` | the current draft |
| `PUT /api/draft` | saves the person's edits to `plan-draft.json` |
| `POST /api/kickoff` | writes `plan.json`, prints `KICKOFF <path>`, exits 0 |
| `POST /api/changes` | writes `plan-changes.json` (the plan plus the person's requests), prints `CHANGES <path>`, exits 0 |

On the page the person can edit any field, move slices up and down, remove or add a slice, leave a note per slice and overall, then press **Ask for changes** or **Kick off**. Flags: `--dir` (default `fanout`), `--port` (default 7900; a busy port moves to the next free one).

Wait for it with whatever wakes you when a background process exits; never poll in chat.

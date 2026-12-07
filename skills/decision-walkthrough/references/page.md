# The answer page

One standalone HTML file (no server, no network) the person opens in a browser and answers in their own time.

## Must have

- **Each question with its context beside it:** the evidence (table, chart, quote, picture) and the directions with their consequences. The person should not need another window to answer.
- **Your recommendation shown as the default**, so the person can touch only the exceptions.
- **A free-text box per question.** One-press options (do / skip / discuss, or the directions) are optional extras, never the only way to answer.
- **Answers saved as they are typed** (browser storage) so a closed tab loses nothing.
- **An export:** a "Download answers" button that saves a JSON file (answers keyed by question id, plus a plain-text rendering), and a "Copy as text" button for pasting into the conversation. Tell the person where downloads land and that you will read the file from there.
- **One "anything else" box** at the end.

## Should have

- Light and dark colour schemes, and a layout that works at phone width.
- Questions grouped by area with a short table of contents.
- Every chart labelled in text (not by colour alone), with a table view.

## Check before handing over

Open it headless at desktop and phone width; no console errors; pressing an option and reloading keeps the answer. Then give the absolute path (and a clickable link where the environment offers one).

## Reading the answers

Read the exported file, write each answer into `RULINGS.md` as a ruling, and say back the ones that need discussion.

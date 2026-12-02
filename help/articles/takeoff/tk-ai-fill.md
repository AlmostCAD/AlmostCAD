---
program: takeoff
area: REVIEW
kind: command
commands: [ai-fill]
keywords: [ai fill, fill the rows, ai, lm studio, worker, read the sheet, score, corrections, local ai]
related: [tk-guide-ai-fill, tk-ask, tk-accept, tk-next]
order: 65
---
# AI Fill…

Asks the AI worker to read every row still to check on the open sheet, one picture at a time, and fill in what it can. Or scores the worker on the rows you corrected yourself.

## How to use it
1. Open the sheet whose rows you want filled.
2. Click **AI Fill…**.
3. In the **AI Fill** window, keep **Fill the … rows still to check on this sheet** picked, and pick the **Model**.
4. Click **Start**. A box names each row as it goes, for example "AI Fill: SA-3 (2 of 18)…". Click **Stop** or press {{key:Esc}} to end it; what it filled so far stays.
5. A message counts what happened, for example "Filled 12 rows, 3 left blank: check them, then Accept".
6. Go through the rows with {{key:N}} and accept each with {{key:A}}.

## Before you start
The worker is a model in LM Studio on this computer or another in your shop. **Server…** gives the port or machine:port. See [Local AI](help:suite-local-ai).

## Tips
- A filled row stays marked to check, with the reason "values from the AI: check them, then Accept".
- A value that does not pass the same checks as a typed one is left out.
- A row with no place on the sheet is not asked at all. A row whose picture could not be taken, or that gets no answer, is skipped and counted: "2 skipped (no picture or no answer)".
- **Score it on the … rows you corrected yourself (every sheet)** is the second choice in the window. See [AI Fill and the score](help:tk-guide-ai-fill).
- AI Fill is in the desktop app only.

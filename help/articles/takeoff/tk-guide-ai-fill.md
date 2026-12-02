---
program: takeoff
area: REVIEW
kind: guide
commands: [ai-fill]
keywords: [ai fill, score, corrections, trust the ai, worker, local ai, how good is the ai, right wrong blank, keep this score]
related: [tk-ai-fill, tk-guide-ask-ai, tk-guide-review, suite-local-ai, tk-edit]
order: 85
---
# AI Fill and the score

**AI Fill…** does what **Ask AI…** does, for every row still to check on a sheet, without you asking each one. The same worker model reads a picture of each row and its own question, such as the air device tag or a duct run's sizes. What it fills in is a suggestion: the row stays marked to check until you accept it.

## Fill a sheet
1. Open the sheet.
2. Click [AI Fill…](cmd:takeoff:ai-fill). The window says how many rows are still to check on this sheet.
3. Pick the **Model** and click **Start**.
4. Watch the box: "AI Fill: … (3 of 18)…". **Stop** or {{key:Esc}} ends it and keeps the rows done so far. The message then says "AI Fill stopped: the rows done so far are kept".
5. When it ends, the message counts the rows filled, left blank and skipped.
6. Press {{key:N}} for the next row to check, look at it on the sheet, press {{key:A}} to accept it or {{key:F2}} to fix it.

A row the worker could not read stays as it was. A value it gives that does not read as that kind of value, such as a CFM that is not a number, is left out.

## Score the worker on your corrections
You find out how good the worker is on your own drawings, not on someone else's test.
1. Correct some rows by hand with **Edit…** ({{key:F2}}). Those are the answers.
2. Click **AI Fill…** and pick **Score it on the … rows you corrected yourself (every sheet)**. It is grayed until you have corrected a row.
3. Click **Start**. The worker is asked each corrected row again. It is shown what the program read, never your answer.
4. The **AI Score** window says, for example, "worker read 9 of 12 corrected values right", then "2 values wrong, 1 left blank, on 8 rows you corrected", and lists every corrected value beside the AI's: ✓ right, ✗ wrong, – blank.
5. Click **Keep This Score** to keep it with the Local AI settings. Preferences › Local AI shows it on its **Score** line.

A model that reads most of your corrections right earns AI Fill on your sets. One that does not stays a suggestion you check row by row, or you try another model.

## Tips
- Only the values you changed count. A field you left as the program read it is not scored.
- The score names the model and the drawing set it was scored on.
- Ask AI, AI Fill and the score all use the worker set in [Local AI](help:suite-local-ai).

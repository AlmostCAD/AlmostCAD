---
program: takeoff
area: REVIEW
kind: guide
commands: [ask]
keywords: [ai, lm studio, local ai, worker, vision model, qwen, ask the ai, shop server, port, server, llm, read a row, suggestion, use this answer]
related: [tk-ask, tk-guide-review, tk-edit, tk-guide-ocr, suite-local-ai, tk-guide-ai-fill]
order: 80
---
# Ask AI on your own server

**Ask AI…** shows a picture of the part of the sheet around one row to an AI model and asks it to read the row. The AI only reads. It never counts. Its answer is a suggestion. You decide.

The AI runs on a computer in your shop. Nothing leaves your network. Ask AI is in the desktop app only, not the web version.

## Set it up once
The AI is the worker model set in Preferences › Local AI: Qwen 3.5 9B in LM Studio, which reads pictures itself. **Set Up Models…** there downloads and loads it. See [Local AI](help:suite-local-ai).

If you set LM Studio up by hand instead: install it on the computer that will run the AI (this one or another in the shop), load a model that can read pictures, and start the server in its Developer tab. It uses port 1234 unless you change it.

## Ask about a row
1. Pick the row.
2. Click [Ask AI…](cmd:takeoff:ask) in the {{ui:REVIEW}} group. A box says "Taking a picture of the sheet…".
3. The **Ask AI** window opens. It shows what the AI will see: the part outlined in orange.
4. Pick the **Model**. The model named in the worker's Model box in Preferences › Local AI is picked first (after Set Up that is "worker"). If that box says automatic, the last model you used is picked, then one that reads pictures. A text embedding model cannot read a picture, so it is left out and the window says so.
5. Read **Your question**. It starts with a question that fits the row, such as the air device tag, a duct run's sizes and system, or a schedule row's cells, or with the last question you asked about this row. Change it if you like.
6. Click **Ask**. A box says "Asking … on this PC…". The answer shows in it as the AI writes it, a value at a time. Click **Stop** or press {{key:Esc}} if it takes too long.
7. The answer shows each value, a **Note**, and whether the AI was sure.
8. Click **Use This Answer** to put the values in the row. Or **Ask Again**, or **Cancel**.

Earlier questions and answers for the row are listed above the question.

## Follow-up questions
Ask again about the same row and the AI is sent the earlier questions and answers for that row with the new question. The picture and what the program read go with the new question as before. So a short question such as "and the minimum?" makes sense to it. The AI is sent the last six.

Click **Start Over** to forget the row's earlier questions and answers, then **Start Over** again in the box that asks ("Start over?"). The button shows only when there are some. A message says "Started over: the earlier questions and answers are forgotten".

## If you stop it, or it goes quiet
- **Stop** keeps what the AI had written, if anything had come. It goes in the list above the question with "stopped" beside its time. The next question is sent with it.
- If nothing comes from LM Studio for the **Give up after** time while it writes (60 seconds at first; 180 seconds, or that time if it is longer, before it starts), the question ends. Change the time in {{ui:File › Preferences… › Local AI}}, in the **Give up after (seconds)** box (1 to 600): [Local AI](help:suite-local-ai). The window says, under Model, "<model> went quiet: nothing came from it for 60 seconds. What it wrote so far is kept above". If nothing had come at all, it says "It may still be loading in LM Studio" instead.
- If LM Studio hangs up in the middle, the window says "LM Studio stopped answering in the middle: what it wrote so far is kept above". What came is kept, with "cut short" beside its time.
- A kept answer that is not whole cannot be used with **Use This Answer**: ask again.
- If your LM Studio version does not stream, the answer shows all at once when it is done.

## What happens to the answer
- The values go in the row. The row stays marked ! with the reason "values from the AI: check them, then Accept".
- A value that does not pass the same checks as a typed one is left out. A message names it, for example "… is no system".
- Press {{key:A}} to accept the row once you have looked. Or press {{key:F2}} and fix it.

## Use a server on another computer
1. Click **Server…** in the Ask AI window.
2. Type the port, for example 1234, for LM Studio on this computer.
3. For another computer, type machine:port, for example 192.168.1.20:1234. A name such as SHOP-PC works too.
4. Confirm. The models are listed again.

The port must be a whole number from 1 to 65535. The machine must be on the shop's network. This is the worker's server in Preferences › Local AI: changing it here changes it there, and for AI Fill.

## If it does not answer
The window says "LM Studio did not answer" (or "The AI server did not answer") with why, and "Start its server (LM Studio's Developer tab) with the worker model loaded, e.g. Qwen3.5-9B." If no model is loaded, the message is "no model is loaded in LM Studio".

## Fill a whole sheet
[AI Fill…](cmd:takeoff:ai-fill), in the {{ui:REVIEW}} group, asks the worker every row still to check on the sheet, one after another, and can score it on rows you corrected. See [AI Fill and the score](help:tk-guide-ai-fill).

## Tips
- The AI reads one row at a time. It does not count.
- For a character no font names, the question is "What is the single character … ?"
- Your questions and the answers are kept for the row, and go with the next question.

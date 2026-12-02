---
program: takeoff
area: REVIEW
kind: command
commands: [ask]
keywords: [ai, ask the ai, lm studio, vision model, read from picture, suggestion, local ai]
related: [tk-guide-ask-ai, tk-ai-fill, tk-edit, tk-accept]
order: 60
---
# Ask AI…

Shows a picture of the picked row to an AI model and asks it to read the row. The answer is a suggestion.

## How to use it
1. Pick a row.
2. Click **Ask AI…**. A box says "Taking a picture of the sheet…".
3. In the **Ask AI** window, pick the **Model** and read **Your question**.
4. Click **Ask**. The words of the answer show in the box as the AI writes them.
5. Click **Use This Answer** to fill the row, or **Ask Again**.
6. Check the row, then press {{key:A}} to accept it.

## Before you start
The AI is the worker model in LM Studio, set in Preferences › Local AI. It can be on this computer or on another in your shop. Use **Server…** to give the port, or machine:port. See [Ask AI on your own server](help:tk-guide-ask-ai) and [Local AI](help:suite-local-ai).

## Tips
- The AI reads one row. It never counts.
- Its values go in the row, and the row stays marked to check until you accept it.
- **Stop** or {{key:Esc}} ends a question that is taking too long. If the AI had written anything, it stays in the list above the question, marked "stopped".
- Ask again about the same row and the AI gets the earlier questions and answers too, so you can follow up ("and the minimum?"). **Start Over** forgets them for this row, once you say yes in the box that asks.
- If nothing comes from the AI for the **Give up after** time (60 seconds at first; three minutes, or that time if it is longer, before its first word, while it reads the picture), the question ends and the window says, under Model, that it went quiet. What it wrote so far is kept.
- To fill every row still to check on a sheet, use **AI Fill…**.
- Ask AI is in the desktop app only. The web version shows a message saying it needs the desktop app.
- If the row has no place on its sheet, the message is "This row has no place on its sheet to show the AI".

## Where it is
{{ui:REVIEW}} · right-click list on a row · button on the row's card

{{show:ask}}

---
program: takeoff
area: REVIEW
kind: guide
commands: [next, accept, edit]
keywords: [review screen, to check, accept row, edit row, leave out, omit, status marks, next check, sort columns, right click row, zoom to row, use the reading]
related: [tk-next, tk-accept, tk-edit, tk-ask, tk-guide-duct-runs, tk-guide-lists, tk-guide-send]
order: 20
---
# The review screen

AlmostTakeoff marks what it was not sure of. Review is where you go through those rows, say they are right, or fix them. What you decide goes into everything you send.

## The marks
Each row has a mark at its right end.
| Mark | Status | Meaning |
| --- | --- | --- |
| ✓ | Read | The engine was sure |
| ✓ | Accepted | You said it is right |
| ✓ | Edited | You changed it by hand |
| ! | To check | It needs a look |
| – | Left out | You left it out of the takeoff |

The picked row's card shows its **Status** and the reasons under **Check**. For example: "no CFM was read for it", or "its tag is on no VAV schedule".

## Go through the rows to check
1. Click [Next to Check](cmd:takeoff:next) or press {{key:N}}. The next row marked ! is picked and shown on its sheet. It goes through every list and starts over at the end. {{key:Shift+N}} goes back.
2. Look at the row's card and at the outlined spot on the sheet.
3. Right? Press {{key:A}} to [Accept](cmd:takeoff:accept). If the row was to check, the next one is picked for you.
4. Wrong? Press {{key:F2}} to [Edit](cmd:takeoff:edit).
5. Not really there, or not new work? Edit it and tick **Leave it out of the takeoff (not really there, or not new work)**.
6. When none are left, a message says "That was the last one to check".

## Edit a row
1. Pick the row and press {{key:F2}}. The **Edit a Row** window opens.
2. Change a value. Once a value differs, the line under its box shows "Read: …", which is what the engine read.
3. Click **Save**.

Other buttons:
- **Use the Reading** goes back to what the engine read. It shows once you have accepted or changed the row.
- **Forget It** is for characters. See [Characters the set cannot name](help:tk-guide-glyphs).
- **Cancel** closes it.

A value that does not read as it should is refused with a message, for example "CFM: "abc" is not a number". It is checked the way the engine checks what it reads.

## Move about the lists
- Click a list name on the left to show it on the right.
- Click a column head to sort. Click it again to turn it round.
- {{key:Up}} and {{key:Down}} step through the rows. {{key:Home}} and {{key:End}} go to the first and last.
- Double-click a row, or press {{key:Enter}}, to zoom to it on the sheet. {{key:Esc}} lets go of the row.
- Click on the sheet to pick the row read there.
- Right-click a row for Accept, Edit…, Ask AI…, Zoom To and Use the Reading.

## Ask AI
**Ask AI…** shows a picture of the row to an AI on your own computer. See [Ask AI](help:tk-guide-ask-ai).

## Rows done by AI control
When an AI app works on the set through AI control (see [AI control](help:suite-ai-control)), a small **AI** tag shows beside the mark of each row it did.
- A row the AI accepted (✓ AI) counts as checked, as if you had accepted it.
- A row the AI changed (! AI) stays to check until you accept it. Its card shows the value the engine read beside the new one, and the **AI** line says "changed by AI control: check it, then Accept".
- A row the AI left out shows – AI.
- **Done by AI**, on the left, lists how many rows of each list the AI did. Click one to see only those rows. **Only what AI did**, above a list, does the same for the list on show.
- Accept or edit a row yourself and its AI tag goes. The AI never changes a row you accepted, edited or left out.

## Tips
- Your review is saved as you go. The status bar shows "Review saved" with the time.
- Accepting a row that is already read is fine. It marks it as yours.
- A row you left out is not sent. A duct run that tapped into a left-out run ends open there.
- When you are done, [send it on](help:tk-guide-send).

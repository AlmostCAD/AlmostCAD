---
program: jdcad
area: DRAWING
kind: command
commands: [dw.text]
keywords: [note, annotation, label, heading text, comment, red note, free text, bold note, bold heading]
related: [cad-dw-leader, cad-dw-dividersheet, cad-drawing-edititem]
order: 150
---
# Text

Text puts a free note on the sheet: a general note, a callout or a review comment.

## How to use it
1. Click **Text** or press {{key:T}}.
2. Click where the note goes.
3. Type the note in the box. Press {{key:Ctrl+Enter}} or click **OK**.
4. The command stays on. Click again for another note. Press {{key:Esc}} to finish.

## Options
| Option | Choices |
| --- | --- |
| Size | Small (0.10"), Normal (0.125"), Large (0.18"), Heading (0.25"), Divider (0.50") |
| Colour | Black, or Red (review / spec comment) |
| Align | Left or Centre |
| Bold | Bold letters, for a heading on the sheet such as FRAMING PLAN |

## Tips
- Start a note with * for an approximation, like *Approximate weight 80-90 lbs.
- Use red for review comments, so they stand out from the shop's own notes.
- To point at a spot, use [Leader](cmd:dw.leader).
- Change a note later with [Edit](cmd:drawing.editItem), or double-click it. Drag it to move it.

## Where it is
{{ui:DRAWING › DRAWING › TEXT}} · key {{key:T}}

{{show:dw.text}}

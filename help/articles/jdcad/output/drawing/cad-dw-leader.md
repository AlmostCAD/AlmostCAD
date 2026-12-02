---
program: jdcad
area: DRAWING
kind: command
commands: [dw.leader]
keywords: [callout, arrow note, note with arrow, pointer, call out]
related: [cad-dw-text, cad-dw-balloon, cad-drawing-edititem]
order: 160
---
# Leader

Leader draws a note with a line to the thing it explains.

## How to use it
1. Click **Leader** or press {{key:L}}.
2. Click what the leader points at: a point, a line or a circle.
3. Click where the text goes.
4. Type the note, then press {{key:Ctrl+Enter}} or click **OK**.
5. Click to start another. Press {{key:Esc}} to finish.

The note box is the same as [Text](cmd:dw.text): Size, Colour, Align and Bold.

## Tips
- A leader that starts on a view belongs to that view. Move the view and the note and its tip go with it.
- The box says it well: leader notes explain why, not just what.
- {{key:Esc}} after the first click drops the pointer spot.
- To label a part with a number from the parts list, use [Balloon](cmd:dw.balloon).

## Where it is
{{ui:DRAWING › DRAWING › TEXT}} · key {{key:L}}

{{show:dw.leader}}

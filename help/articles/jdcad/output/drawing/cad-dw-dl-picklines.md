---
program: jdcad
area: DRAWING
kind: command
commands: [dw.dl.pickLines]
keywords: [pick lines, copy a line, trace a wall, trace a duct, line on a grid line, offset from a wall]
related: [cad-guide-draft-on-sheet, cad-dw-dl-line]
order: 58
---
# Pick Lines

Click a line on the sheet and a drafting line is drawn on top of it: a duct's side, a wall or grid line of the plan's background, a view's edge, or a drafting line.

## How to use it
1. Click **Pick Lines** in the LINES group's menu.
2. Point at a line. The drafting line it would make is shown.
3. Click to make it. Keep clicking for more.

## Good to know
- With **Offset** set, the line goes that far toward the side the pointer is on.
- The new line goes on the view of the line picked (or the view under it), so it moves with that view. Set **Draw On** to the paper to keep it off the view.

## Where it is
{{ui:DRAWING › DRAFT › LINES}} (in the menu)

{{show:dw.dl.pickLines}}

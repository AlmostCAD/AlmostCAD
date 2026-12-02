---
program: jdcad
area: DRAWING
kind: command
commands: [dw.dl.line]
keywords: [line, detail line, dl, draw a line, chain, offset, radius, round the corners, shift, typed length, straight line]
related: [cad-guide-draft-on-sheet, cad-dw-dl-pline, cad-dw-dl-picklines, cad-dw-dl-style]
order: 50
---
# Line

Draw straight lines on the sheet (DL).

## How to use it
1. Click **Line**, or type **DL**.
2. Click where the line starts, then each next point. Or type a length (10'6", or 3'<45 for an angle too) and press **Enter**.
3. Press **Enter** or **Esc** to end. A second **Esc** ends the tool.

## Its window
- **Chain** (on to start): each line starts where the last one ended. Turned off, each line takes two clicks.
- **Offset**: the lines go that far to the left of the way you draw. **Space** puts them on the other side.
- **Radius (round each corner)**: with Chain on, each corner gets an arc of that radius.
- **Line Style**, **Color** and **Draw On**, as most drafting tools have.

## Good to know
- Hold **Shift** to keep a line straight across or up and down.
- A chain is one step in Undo. The lines in it stay separate lines.
- **Backspace** takes back the last point.

## Where it is
{{ui:DRAWING › DRAFT › LINES}} · the key DL

{{show:dw.dl.line}}

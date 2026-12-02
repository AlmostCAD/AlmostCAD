---
program: jdcad
area: DRAWING
kind: command
commands: [dw.fill]
keywords: [fill between two ends, fill between 2 ends, f2e, join two ends, connect two ducts, close a gap, duct between ends]
related: [cad-guide-draw-duct-on-sheet, cad-dw-duct, cad-takeoff-fill]
order: 31
---
# Fill Between Two Ends

Joins two open duct ends on a shop drawing's duct plan with duct. Its keys are F2E. It is TAKEOFF's [Fill Between Two Ends](cmd:takeoff.fill), working on the sheet.

## How to use it
1. Click **Fill Between Two Ends**, or type **F2E**. Every open or capped end shows an orange +. Pick one of those.
2. Click the first end.
3. Point at the end to join it to. The duct that would join them is drawn in orange.
4. Click it. The two duct lines are now one.

## What it makes
- Ends in line: a straight, or a jog of two elbows when they are side by side. This is what dragging one end onto the other makes.
- Ends whose lines cross: one elbow where they cross.
- Anything else: square turns round to it, the fewest it takes. It keeps a straight off each end and room between the turns.
- The new duct is the size of the first end. Where the second end is another size, the transition goes in by itself.

## Good to know
- With one end picked, it starts from that end.
- **Backspace** lets go of the first end. **Esc** stops.
- When no route fits, the hint says so, and nothing is made. Draw the duct with [Duct](cmd:dw.duct) instead.
- You cannot pick the other end of the first end's own line.
- It is one step in Undo.

## Where it is
{{ui:DRAWING › DUCT › EDIT}} · the keys F2E · the right-click of a straight at an open end

{{show:dw.fill}}

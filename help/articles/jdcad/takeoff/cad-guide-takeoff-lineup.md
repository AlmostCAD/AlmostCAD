---
program: jdcad
area: TAKEOFF
kind: guide
commands: [takeoff.lineUp]
keywords: [sheet off, drawing does not match, calibrate sheet, align pdf, rotate sheet, scale sheet, register, two point alignment, sheet in wrong place]
related: [cad-takeoff-lineup, cad-takeoff-opensheet, cad-guide-takeoff-open, cad-troubleshoot-takeoff]
order: 20
---
# Line up the sheet

Use this when the duct you built does not sit over the duct drawn on the sheet. You show AlmostCAD two places that should match. The sheet moves, turns and scales to fit them.

## Before you start
- The sheet must be open. See [Open a takeoff and its sheet](help:cad-guide-takeoff-open).
- Find two points you can see on both: a duct corner, the crossing of two grid lines, the end of a main. Pick points far apart. One near each end of the plan is best.

## Steps
1. Click **Line Up the Sheet**. Playing stops.
2. The hint line says "Click a point on the sheet". Click the first point on the drawing.
3. The hint says "Click where that point belongs on the takeoff". Click the same spot on the built duct. The click lands on the duct under the pointer.
4. The hint says "Click a second point on the sheet, away from the first". Click it.
5. The hint says "Click where the second point belongs". Click the same spot on the built duct.
6. The sheet moves, turns and scales. The message says "The sheet is lined up: 1/8" = 1'-0"", and the angle if it turned.

## If the numbers look wrong
After the fourth click, if the new scale is far from the old one (about one and a half times or more) or the sheet turns more than 15 degrees, a window asks "Line it up anyway?"
- Click **Cancel** if it looks like a mis-click. The message says "The sheet stays where it was".
- Click **Line Up** if you know the sheet really is that far off.

If the two points are on one spot, the message says "The two points are on one spot: pick two points apart". Start again.

## Tips
- Press {{key:Esc}} at any click to stop. The message is "Line up cancelled".
- The scale is shown in shop words, like 1/8" = 1'-0". If it does not match a usual scale, it shows points per foot.
- One step in Undo puts it back.
- Lining up fixes only the sheet. It does not move the built duct.

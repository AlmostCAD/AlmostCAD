---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.lineUp]
keywords: [align sheet, calibrate, scale the sheet, rotate the sheet, register pdf, match underlay, sheet is off, sheet does not fit]
related: [cad-guide-takeoff-lineup, cad-takeoff-opensheet]
order: 40
---
# Line Up the Sheet

Moves, turns and scales the sheet under the takeoff until two points on the sheet land on the two places they belong.

## How to use it
1. Make sure a sheet is open. If not, a message says "Open a sheet first (SHEETS > Open Sheet)".
2. Click **Line Up the Sheet**. Playing stops.
3. Click a point on the sheet. The hint says "a duct corner, a grid line crossing".
4. Click where that point belongs on the takeoff.
5. Click a second point on the sheet, away from the first.
6. Click where the second point belongs.
7. The message says "The sheet is lined up", with the new scale.

## Tips
- Pick two points far apart. The farther apart, the better the fit.
- For the second click of each pair, click the takeoff's duct. The click lands on the duct under the pointer.
- If the result changes the scale a lot or turns the sheet more than 15 degrees, a window asks "Line it up anyway?" It is usually a mis-click. Click **Cancel** and start again.
- Press {{key:Esc}} to stop. The message is "Line up cancelled".
- It is one step in Undo.

## Where it is
{{ui:TAKEOFF › SHEETS › SHEET}}

{{show:takeoff.lineUp}}

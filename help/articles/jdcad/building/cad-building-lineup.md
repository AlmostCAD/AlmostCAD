---
program: jdcad
area: BUILDING
kind: command
commands: [building.lineUp]
keywords: [align sheet, calibrate, scale the sheet, register]
related: [cad-guide-building-sheet, cad-building-opensheet]
order: 206
---
# Line Up the Sheet

Moves, turns and scales the sheet until two points on the sheet land on the two places they belong.

## How to use it
1. Make sure the level has a sheet. If not, a message says "Open a sheet first".
2. Click {{ui:BUILDING › DRAW › SHEET}} › **Line Up the Sheet**.
3. Click a point on the sheet, for example a wall corner or a grid line crossing.
4. Click where that point belongs on the plan: a wall end, a wall face, a grid line or crossing snaps.
5. Click a second point on the sheet, away from the first, and then where it belongs.

The message says "The sheet is lined up", with the scale. If it changes the scale a lot or turns the sheet more than 15 degrees, a window asks "Line it up anyway?". Esc stops with "Line up cancelled". It is one step in Undo.

## Where it is
{{ui:BUILDING › DRAW › SHEET}}

{{show:building.lineUp}}

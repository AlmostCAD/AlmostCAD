---
program: jdcad
area: DRAWING
kind: command
commands: [dw.teeUp, dw.teeDown]
keywords: [tee up, riser, tee down, drop, riser off a duct, drop off a duct, rising branch]
related: [cad-guide-draw-duct-on-sheet, cad-dw-ductfitting]
order: 39
---
# Tee Up (Riser) and Tee Down (Drop)

Put a riser or a drop on a straight of a shop drawing's duct plan, the duct carrying on through. They are TAKEOFF's tools of the same names, working on the sheet.

## How to use them
1. Click **Tee Up (Riser)** or **Tee Down (Drop)**.
2. Type the riser's or the drop's size. If it goes to a unit, type the unit's tag too, or leave it blank.
3. Click on a straight.

## What they make
- **Tee Up (Riser)**: a riser rises off the top of the straight to the roof. With a unit typed, the unit stands on the roof over it.
- **Tee Down (Drop)**: a drop goes down off the bottom of the straight. With a unit typed, the unit stands on the floor under it.

They go on rectangular duct only. The riser or drop must fit on the duct: a round one needs a duct 2" wider than it. Each is one step in Undo.

## Where they are
{{ui:DRAWING › DUCT › HVAC}} and {{ui:DRAWING › DUCT › RECT}} (in the menus)

{{show:dw.teeUp}}

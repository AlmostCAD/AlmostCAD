---
program: jdcad
area: DRAWING
kind: command
commands: [dw.fit.straight, dw.fit.radiusElbow, dw.fit.sqThroatElbow, dw.fit.sqElbow, dw.fit.transition, dw.fit.boot, dw.fit.sqToRound, dw.fit.tee, dw.fit.cross, dw.fit.tap, dw.fit.endCap, dw.fit.roundStraight, dw.fit.goreElbow, dw.fit.reducer, dw.fit.roundTee, dw.fit.lateral, dw.fit.roundCross, dw.fit.roundCap]
keywords: [rect, round, radius elbow, square throat elbow, square elbow, transition, offset, boot, square to round, tee, cross, tap collar, end cap, gored elbow, reducer, lateral, round tee, fitting on the sheet, duct tab drawing]
related: [cad-guide-draw-duct-on-sheet, cad-guide-takeoff-duct-tab, cad-dw-ductfitting]
order: 41
---
# The fitting tools on the sheet

DRAWING's **DUCT** tab has the same RECT and ROUND tools as TAKEOFF's DUCT tab and DESIGN's, with the same names and pictures. Each one puts its fitting in the takeoff where you point on a shop drawing's duct plan, connected.

## The tools
| Group | On the ribbon | Also in the group's menu |
| --- | --- | --- |
| RECT | Straight Duct, Radius Elbow, Square Throat & Heel Elbow, Transition / Offset, Square to Round, Rect Tee | Square Throat Elbow, Boot, Rect Cross, Rect Tap Collar, End Cap, Tee Up (Riser), Tee Down (Drop) |
| ROUND | Round Duct, Gored Elbow, Round Reducer, Round Tee | Round Lateral, Round Cross, Round End Cap |

## Place a fitting
1. Click a tool in {{ui:DRAWING › DUCT}}. Its window opens with the tool's name on top.
2. Point at the duct on the plan. Elbows, boots and caps go on a duct's end. Tees, taps and crosses go on the side of a straight. Transitions and reducers go in a straight.
3. The fitting is drawn in orange where it would go.
4. Click to place it. It is one step in Undo, named after the tool.
5. The tool stays on for the next one. Click **OK** to end. **Cancel** takes back everything you placed with it.

**Straight Duct** and **Round Duct** draw new duct, as [Duct](cmd:dw.duct) does. They work like Duct: each run you draw ends the tool, and **Cancel** stops without undoing anything.

The window's rows (Turn, Size After, Up / Down, Branch Size, Connectors & Seam, Material & Gauge) are TAKEOFF's: see [The DUCT tab](help:cad-guide-takeoff-duct-tab).

## Where they are
{{ui:DRAWING › DUCT › RECT}} and {{ui:DRAWING › DUCT › ROUND}}

{{show:dw.fit.radiusElbow}}

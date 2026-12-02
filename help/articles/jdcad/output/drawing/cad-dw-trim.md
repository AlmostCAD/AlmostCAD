---
program: jdcad
area: DRAWING
kind: command
commands: [dw.trimCorner, dw.trimToDuct]
keywords: [trim extend to corner, trim extend, tr, extend to duct, join at a corner, make an elbow, run onto a duct, tap onto]
related: [cad-guide-modify-duct-on-sheet, cad-dw-fill]
order: 48
---
# Trim/Extend to Corner and Trim/Extend to Duct

Carry duct lines to where they meet, on a shop drawing's duct plan. Its keys are TR.

## Trim/Extend to Corner
1. Click **Trim/Extend to Corner**, or type **TR**.
2. Click the straight at the end of one duct line, then the straight at the end of another. What it would make is drawn in orange.
3. Click. Both run on, or are cut back, to where their lines cross, and an elbow joins them.

## Trim/Extend to Duct
1. Click **Trim/Extend to Duct**.
2. Click the duct to run onto.
3. Click each duct line to carry to it. It runs on along its own line, or is cut back, and taps on.

The duct clicked first stays the one to run onto until you press **Backspace**.

## Good to know
- The ends must be open or capped. A connected end says to disconnect it first.
- The elbow at a corner is 90° at most. Lines that run side by side never meet.
- Both tools stay on for the next. **Backspace** starts over. **Esc** stops.
- Each join is one step in Undo.

## Where they are
{{ui:DRAWING › DUCT › MODIFY}} (Trim/Extend to Duct in the menu) · the keys TR

{{show:dw.trimCorner}}

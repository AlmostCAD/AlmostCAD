---
program: jdcad
area: DRAWING
kind: command
commands: [dw.quickDim]
keywords: [quick dimension, qdim, dimension string, grid lines, duct center lines, locate duct, field dimensions, many dimensions at once]
related: [cad-dw-dim, cad-dw-dimcontinue, cad-dw-dimbaseline]
order: 143
---
# Quick Dimension

Quick Dimension puts a whole string of dimensions on a duct plan at once: from grid line to duct center line to the next, across a box you draw with two clicks. It is made for locating duct in the field.

## How to use it
1. Click **Quick Dimension**.
2. Click one corner of a box on a duct plan, then the other corner. The first click must be on a duct plan, or you get "Start the box on a duct plan". Make the box long the way you want to measure: a wide box measures left to right across lines that run up and down, a tall box measures up and down across level lines.
3. The grid lines and duct center lines the box crosses light up. Move the pointer to where the string goes and click.

Each pair of lines next to each other gets a dimension, square across them, and a note says how many. The string is one step in Undo. Each dimension follows its duct, like any dimension on a duct plan.

## Good to know
- Only grid lines and duct center lines count. Duct walls and other lines are left out.
- Two lines within 1/2" of each other count once.
- A box that crosses fewer than two such lines gives "The box must cross two grid lines or duct center lines at least, square to its long way".
- Press {{key:Esc}} to start the box over, and again to leave.

## Where it is
{{ui:DRAWING › DRAWING › DIMENSIONS}} · type QDIM on the sheet

{{show:dw.quickDim}}

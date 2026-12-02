---
program: jdcad
area: DRAWING
kind: command
commands: [dw.dimContinue]
keywords: [continue, continue dimension, dimcontinue, dco, dimension string, chain dimension, string of dimensions, end to end, grid to duct, locate duct]
related: [cad-dw-dim, cad-dw-dimbaseline, cad-dw-quickdim]
order: 141
---
# Continue

Continue goes on from a linear dimension: each point you pick is dimensioned from the one before, on the same dimension line, end to end.

## How to use it
1. Make a linear dimension with [Dimension](cmd:dw.dim), then click **Continue**. It goes on from the last dimension you made. If that is not a linear dimension on this sheet, click the linear dimension to go on from.
2. Click the next point. A dimension from the last point to it goes on the same line. A click on no point gives "Pick a point".
3. Keep clicking points. Each one is one step in Undo.
4. Press {{key:Esc}} to end.

## A string across parallel lines
When the dimension you go on from measures across two parallel lines, like a grid line to a duct's center line, Continue asks for the next parallel line instead of a point. Click the next duct center line, wall or grid line. A line that is not parallel gives "Pick a line parallel to the dimension's".

Each dimension in the string is anchored like any dimension on a duct plan, so it follows its duct.

## Where it is
{{ui:DRAWING › DRAWING › DIMENSIONS}} · type DCO on the sheet

{{show:dw.dimContinue}}

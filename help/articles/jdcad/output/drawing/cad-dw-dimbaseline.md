---
program: jdcad
area: DRAWING
kind: command
commands: [dw.dimBaseline]
keywords: [baseline, baseline dimension, dimbaseline, dba, from one point, datum, stacked dimensions, running dimension]
related: [cad-dw-dim, cad-dw-dimcontinue, cad-dw-quickdim]
order: 142
---
# Baseline

Baseline dimensions every point you pick from the same first point, each dimension a step further out than the one before.

## How to use it
1. Make a linear dimension with [Dimension](cmd:dw.dim), then open the **DIMENSIONS** menu and click **Baseline**. It starts from the first point of the last dimension you made. If that is not a linear dimension on this sheet, click the linear dimension to start from.
2. Click the next point. Its dimension goes from the first point, 3/8" further out on the paper than the last one. A click on no point gives "Pick a point".
3. Keep clicking points. Each one is one step in Undo.
4. Press {{key:Esc}} to end.

When the first dimension measures across two parallel lines, Baseline asks for the next parallel line, and measures from the first line to it.

## Where it is
{{ui:DRAWING › DRAWING › DIMENSIONS}}, in the menu · type DBA on the sheet

{{show:dw.dimBaseline}}

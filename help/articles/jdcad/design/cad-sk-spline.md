---
program: jdcad
area: DESIGN
kind: command
commands: [sk.spline]
keywords: [spline, curve, freeform curve, fit point spline, smooth curve]
related: [cad-sk-arc3, cad-sweep]
order: 123
---
# Fit Point Spline

Fit Point Spline draws a smooth curve that passes through the points you click.

## How to use it
1. In a sketch, click **Fit Point Spline**. It is in the menu under **CREATE** in the SKETCH tab.
2. Click the points the curve must pass through, one after another.
3. Press {{key:Enter}} or double-click to finish.

The spline needs at least two points. Pressing {{key:Esc}} also finishes it when two or more points are placed.

## Tips
- Click an existing point or a line end to start or end the curve there.
- A spline is a good sweep path. See [Sweep](cmd:sweep).
- For a plain round corner, [Sketch Fillet](cmd:sk.fillet) or an arc is easier to dimension.

## Where it is
{{ui:DESIGN › SKETCH › CREATE}} (open the menu under the group name)

{{show:sk.spline}}

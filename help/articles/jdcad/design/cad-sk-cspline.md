---
program: jdcad
area: DESIGN
kind: command
commands: [sk.cspline]
keywords: [control point spline, control vertex, cv spline, b-spline, smooth curve]
related: [cad-sk-spline, cad-sk-conic, cad-guide-sketch-curves-text]
order: 128
---
# Control Point Spline

Control Point Spline draws a smooth curve shaped by control points. The curve starts on the first point and ends on the last; in between it is pulled toward the points but does not pass through them.

## How to use it
1. In a sketch, click **Control Point Spline**. It is in the menu under **CREATE** in the SKETCH tab, after [Fit Point Spline](cmd:sk.spline).
2. Click the control points one after another. The dashed control polygon and the curve show as you go.
3. To finish it open, press {{key:Enter}} or double-click.
4. To close it into a loop, click the first point again (after at least three points).

Pressing {{key:Esc}} with two or more points placed finishes the spline open.

## Changing its shape
Drag a control point to reshape the curve. The control points are sketch points: dimension them or constrain them like any points.

The curve is a degree 3 spline. With fewer than four control points it is made with a lower degree.

## Constraints
- [Tangent](cmd:sk.c.tangent) at an end it shares with a line or an arc makes them meet smoothly: its second control point lines up with that line, or square to the arc's radius there.
- A point cannot sit on a control point spline: use its ends.

## Tips
- A closed control point spline is a profile, and its side extrudes as a smooth face.

## Where it is
{{ui:DESIGN › SKETCH › CREATE}} (open the menu under the group name)

{{show:sk.cspline}}

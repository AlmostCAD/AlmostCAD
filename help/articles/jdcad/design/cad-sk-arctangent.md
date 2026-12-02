---
program: jdcad
area: DESIGN
kind: command
commands: [sk.arcTangent]
keywords: [tangent arc, smooth arc, arc from line end, blend arc]
related: [cad-sk-line, cad-sk-arc3, cad-sk-c-tangent]
order: 119
---
# Tangent Arc

Tangent Arc draws an arc that starts at the end of a line or arc and leaves it smoothly, with no corner.

## How to use it
1. In a sketch, click **Tangent Arc**. It is in the menu under **CREATE** in the SKETCH tab.
2. Click the end point of a line or an arc.
3. Click where the new arc ends. The arc is made.

If the first click is not on the end of a line or arc, AlmostCAD says "Start the tangent arc on the end of a line or arc" and waits for another click.

## What it adds for you
A tangent constraint between the old line or arc and the new arc, so they stay smooth if you change something.

## Tips
- You can also make a tangent arc while drawing with [Line](cmd:sk.line): press on the last point and drag.
- If you made the arc and want it smooth against a shape that is already there, add a [Tangent](cmd:sk.c.tangent) constraint.

## Where it is
{{ui:DESIGN › SKETCH › CREATE}} (open the menu under the group name)

{{show:sk.arcTangent}}

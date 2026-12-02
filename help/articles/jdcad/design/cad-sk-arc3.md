---
program: jdcad
area: DESIGN
kind: command
commands: [sk.arc3]
keywords: [arc, three point arc, curve, radius arc, 3 point arc]
related: [cad-sk-arccenter, cad-sk-arctangent, cad-sk-fillet]
order: 117
---
# 3-Point Arc

3-Point Arc draws an arc from its two ends and one point along the curve.

## How to use it
1. In a sketch, click **3-Point Arc**.
2. Click the start of the arc.
3. Click the end of the arc.
4. Move the cursor to bend the arc and click a point on it. The arc is made.

## The first leg
While you place the end, the line from the start shows the same cue as [Line](cmd:sk.line): red when it is level, green when it is plumb.

## Tips
- The arc bends toward the side where you click the third point.
- To set the radius by a dimension, add [Sketch Dimension](cmd:sk.dim) on the arc after it is drawn.
- If the arc should flow out of a line without a corner, use [Tangent Arc](cmd:sk.arcTangent) instead.
- To round a corner between two lines, use [Sketch Fillet](cmd:sk.fillet).

## Where it is
{{ui:DESIGN › SKETCH › CREATE}}

{{show:sk.arc3}}

---
program: jdcad
area: DESIGN
kind: command
commands: [sk.ellipseArc]
keywords: [elliptical arc, partial ellipse, oval arc, ellipse arc]
related: [cad-sk-ellipse, cad-sk-c-tangent, cad-guide-sketch-curves-text]
order: 126
---
# Elliptical Arc

Elliptical Arc draws part of an ellipse. You set the ellipse first, then where the arc starts and where it ends.

## How to use it
1. In a sketch, click **Elliptical Arc**. It is in the menu under **CREATE** in the SKETCH tab.
2. Click the center.
3. Click the end of one axis.
4. Move the cursor out to set how wide it is the other way and click. The whole ellipse shows dashed.
5. Click where the arc starts. The point lands on the ellipse.
6. Click where the arc ends. The arc runs counterclockwise from the start to the end.

## What it adds for you
The arc, its center, its two axis end points, its start and end points, and the two dashed axis lines from the center, the same as [Ellipse](cmd:sk.ellipse).

## Constraints and dimensions
- Its ends stay on the ellipse when the sketch solves.
- [Tangent](cmd:sk.c.tangent) at an end it shares with a line or an arc makes them meet smoothly.
- [Sketch Dimension](cmd:sk.dim) on the arc gives its major radius or its minor radius.

## Tips
- Close it with lines to make a profile, such as a half ellipse with a line across its center.

## Where it is
{{ui:DESIGN › SKETCH › CREATE}} (open the menu under the group name)

{{show:sk.ellipseArc}}

---
program: jdcad
area: DESIGN
kind: command
commands: [sk.ellipse]
keywords: [ellipse, oval, major axis, minor axis, major radius, minor radius]
related: [cad-sk-ellipsearc, cad-sk-dim, cad-sk-c-tangent, cad-guide-sketch-curves-text]
order: 125
---
# Ellipse

Ellipse draws a full ellipse. You click its center, the end of one axis, then how wide it is the other way.

## How to use it
1. In a sketch, click **Ellipse**. It is in the menu under **CREATE** in the SKETCH tab.
2. Click the center.
3. Click the end of one axis. This sets that axis's direction and half length.
4. Move the cursor out to set how wide the ellipse is the other way and click. The ellipse is made.

The longer of the two axes is the major axis, whichever one you clicked first. Two axes of the same length make a circle, so the tool says "Make the two axes different lengths (equal axes make a circle)" and waits for another click.

## Typing a size
After the first click a **Radius** box follows the cursor: type the half length of the first axis. After the second click an **Other Radius** box takes its place, for the other half axis. Press {{key:Enter}} to place it. Each typed size becomes a dimension: a major radius or a minor radius, from the center to that axis end.

## What it adds for you
The ellipse, its center and its two axis end points, and two dashed construction lines from the center to the axis ends. Constrain those lines to turn the ellipse: make the major axis line horizontal to level the ellipse, or dimension its angle.

## Constraints and dimensions
- [Sketch Dimension](cmd:sk.dim) on the ellipse gives its major radius or its minor radius, whichever axis the cursor is nearer when you place it.
- A point can sit on an ellipse with [Coincident](cmd:sk.c.coincident).
- [Tangent](cmd:sk.c.tangent) makes a line, circle, arc or another ellipse touch it. Where they share no end, a point of contact is added with the constraint and goes when the constraint is deleted.
- [Concentric](cmd:sk.c.concentric) puts its center on a circle's or arc's center.
- A minor radius larger than the major radius cannot be solved: the dimension is not changed.

## Tips
- A closed ellipse is a profile: extrude it, cut with it or revolve it. Its side comes out smooth, not in flat strips.
- [Trim](cmd:sk.trim) an ellipse crossed by two curves and the rest of it stays as an elliptical arc.

## Where it is
{{ui:DESIGN › SKETCH › CREATE}} (open the menu under the group name)

{{show:sk.ellipse}}

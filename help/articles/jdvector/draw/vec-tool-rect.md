---
program: jdvector
area: Tools
kind: command
commands: [tool.rect]
keywords: [rectangle, square, rounded corner, corner radius, box]
related: [vec-guide-shapes, vec-tool-ellipse]
order: 70
---
# Rectangle

Draws a rectangle, square or rounded-corner rectangle.

## How to use it
1. Press {{key:M}}.
2. Drag corner to corner. {{key:Alt}} draws from the center, {{key:Shift}} makes a square.
3. Or click without dragging. The RECTANGLE box asks for **Width**, **Height** and **Corner radius**. Press {{key:Enter}}.

## Tips
- A radius of 0 is square. It can be at most half the shorter side. The corners are true arcs.
- While dragging, {{key:Up}} and {{key:Down}} change the corner radius, {{key:Left}} makes it 0, {{key:Right}} the most the box allows. The options bar has **Corner radius** too.
- It stays a live shape. Change it later in the Properties panel, or use [Expand Shape](cmd:object.expandShape) to make it a plain path.

## Where it is
{{ui:Tool strip}} (shares a button with the other shapes) · key {{key:M}}

{{show:tool.rect}}

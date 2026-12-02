---
program: jdvector
area: Tools
kind: command
commands: [tool.ellipse]
keywords: [ellipse, circle, hole, round]
related: [vec-guide-shapes, vec-tool-rect, vec-guide-dxf]
order: 80
---
# Ellipse

Draws an ellipse or a circle.

## How to use it
1. Press {{key:L}}.
2. Drag across the box. {{key:Alt}} draws from the center, {{key:Shift}} makes a circle.
3. Or click without dragging. The ELLIPSE box asks for **Width** and **Height**. Type the same number for a circle.

## Tips
- A circle is made of true arcs, so a hole goes out in the DXF as a circle, not a many-sided polygon.
- It stays a live shape until you use [Expand Shape](cmd:object.expandShape).

## Where it is
{{ui:Tool strip}} (shares a button with the other shapes) · key {{key:L}}

{{show:tool.ellipse}}

---
program: jdvector
area: Tools
kind: command
commands: [tool.direct]
keywords: [direct selection, anchor point, move point, edit points, handles]
related: [vec-guide-selection, vec-tool-group-select, vec-tool-lasso]
order: 20
---
# Direct Selection

Selects and moves single anchor points and segments instead of whole objects.

## How to use it
1. Press {{key:A}}, or click the triangle on the second strip button and pick it.
2. Click an anchor point or a segment, then drag it to move it. Drag a box to select several points. {{key:Shift}} adds.
3. {{key:Alt}} while dragging a handle breaks it so the two sides move on their own.

## Tips
- {{key:Alt}}+click selects a whole path, {{key:Alt}}+drag moves a copy.
- {{key:Delete}} with points selected removes them and the segments touching them, which leaves a gap. To close up over a point, use [Delete Anchor Point](cmd:tool.delete-anchor).

## Where it is
{{ui:Tool strip}} (shares a button with Group Selection and Lasso) · key {{key:A}}

{{show:tool.direct}}

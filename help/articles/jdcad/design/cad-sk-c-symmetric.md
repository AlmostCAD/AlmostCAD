---
program: jdcad
area: DESIGN
kind: command
commands: [sk.c.symmetric]
keywords: [symmetry, mirror constraint, balanced, centered about a line]
related: [cad-sk-mirror, cad-sk-c-equal, cad-sk-c-midpoint]
order: 160
---
# Symmetry

Symmetry keeps two things the same distance from a line, on opposite sides of it.

## How to use it
1. In a sketch, pick the two things and then the line of symmetry, three picks in all. Then click **Symmetry**. It applies at once.
2. Or click **Symmetry** first. The prompt reads "Select two entities, then the symmetry line". Click the two things, then the line.

## Tips
- A construction line makes a good line of symmetry.
- To center a part about the origin, make the two sides symmetric about a construction line through the origin.
- If the constraint conflicts with existing ones, AlmostCAD undoes it and says "That constraint conflicts with existing constraints or dimensions."

## Where it is
{{ui:DESIGN › SKETCH › CONSTRAINTS}} (open the menu under the group name)

{{show:sk.c.symmetric}}

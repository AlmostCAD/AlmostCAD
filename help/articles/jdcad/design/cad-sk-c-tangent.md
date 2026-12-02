---
program: jdcad
area: DESIGN
kind: command
commands: [sk.c.tangent]
keywords: [smooth, blend, touch, tangent line, tangent arc]
related: [cad-sk-arctangent, cad-sk-fillet, cad-sk-c-concentric]
order: 152
---
# Tangent

Tangent makes a line and a circle or arc touch smoothly, with no corner. It also works on two arcs.

## How to use it
1. In a sketch, pick the two curves first, then click **Tangent**. It applies at once.
2. Or click **Tangent** first. The prompt reads "Select a line and an arc/circle, or two arcs". Click the two curves.

## Tips
- Two straight lines cannot be tangent. Use [Parallel](cmd:sk.c.parallel) or [Collinear](cmd:sk.c.collinear) for lines.
- The curves have to be near each other for the result to look right. Draw them close, then add the constraint.
- If the constraint conflicts with existing ones, AlmostCAD undoes it and says "That constraint conflicts with existing constraints or dimensions."

## Where it is
{{ui:DESIGN › SKETCH › CONSTRAINTS}}

{{show:sk.c.tangent}}

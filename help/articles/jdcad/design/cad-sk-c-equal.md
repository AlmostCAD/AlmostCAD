---
program: jdcad
area: DESIGN
kind: command
commands: [sk.c.equal]
keywords: [same size, same length, equal length, equal radius, match]
related: [cad-sk-c-symmetric, cad-sk-dim]
order: 153
---
# Equal

Equal makes two lines the same length, or two circles the same size.

## How to use it
1. In a sketch, pick the two things first, then click **Equal**. It applies at once.
2. Or click **Equal** first. The prompt reads "Select two lines or two circles". Click the two things.

## Tips
- Use Equal on the four holes in a plate, so one dimension controls all of them.
- Equal is a good way to keep a slot or a polygon even. The polygon and slot tools add it for you.
- If the constraint conflicts with existing ones, AlmostCAD undoes it and says "That constraint conflicts with existing constraints or dimensions."

## Where it is
{{ui:DESIGN › SKETCH › CONSTRAINTS}}

{{show:sk.c.equal}}

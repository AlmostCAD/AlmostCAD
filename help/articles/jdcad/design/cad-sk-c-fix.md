---
program: jdcad
area: DESIGN
kind: command
commands: [sk.c.fix]
keywords: [lock, fixed, pin, anchor point, unlock, unfix]
related: [cad-sk-dim, cad-guide-sketching]
order: 159
---
# Fix/Unfix

Fix/Unfix locks geometry in place so it cannot move. Use it again to let go.

## How to use it
1. In a sketch, pick the geometry first, then click **Fix/Unfix**. It applies at once.
2. Or click **Fix/Unfix** first. The prompt reads "Select geometry to fix/unfix". Click the geometry.

## Tips
- Fixed geometry counts as fully defined, so it shows black (white on the dark theme).
- Projected geometry is fixed already.
- Fix one point of a drawing to anchor it, then dimension the rest from that point.
- If the constraint conflicts with existing ones, AlmostCAD undoes it and says "That constraint conflicts with existing constraints or dimensions."

## Where it is
{{ui:DESIGN › SKETCH › CONSTRAINTS}} (open the menu under the group name)

{{show:sk.c.fix}}

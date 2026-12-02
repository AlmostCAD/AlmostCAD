---
program: jdcad
area: DESIGN
kind: command
commands: [surf.stitch]
keywords: [sew, knit, join surfaces, make solid, watertight]
related: [cad-guide-surfaces, cad-surf-unstitch, cad-surf-patch]
order: 413
---

# Stitch

Stitch sews surfaces together where their edges meet. Closed all round, they become a solid.

## How to use it
1. Click **Stitch** under **MODIFY** in the SURFACE tab.
2. Click the surfaces, in the canvas or on their browser rows.
3. Set the **Tolerance**.
4. Click **OK**.

## Options
- **Stitch Surfaces**: the surface bodies to sew.
- **Tolerance**: edges this close are sewn together (0.001 in to start).
- **Make Solid When Closed**: on: a closed result becomes a solid.

## Tips
- A result that is still open stays a surface, and the step says how many open edges are left.
- Surfaces that do not all meet within the tolerance come out in pieces, and the step says how many.

## Where it is
{{ui:DESIGN › SURFACE › MODIFY}} (open the menu under the group name)

{{show:surf.stitch}}

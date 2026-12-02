---
program: jdcad
area: DESIGN
kind: command
commands: [surf.extend]
keywords: [extend surface, lengthen surface]
related: [cad-guide-surfaces, cad-surf-ruled]
order: 412
---

# Extend

Extend carries open edges of a surface on by a distance.

## How to use it
1. Click **Extend** under **MODIFY** in the SURFACE tab.
2. Click open edges of a surface (an edge where two faces meet is not one).
3. Type the **Extend Distance** and pick the **Extend Type**.
4. Click **OK**.

## Options
- **Edges**: open edges of surface bodies.
- **Extend Distance**: how far.
- **Extend Type**: Natural (the face's own surface carried on), Tangent (on in the way it leaves the edge) or Perpendicular (square to the surface).

## Tips
- Natural needs a face that is its surface's whole rectangle; on a trimmed face the edge is extended tangent and the step says so.

## Where it is
{{ui:DESIGN › SURFACE › MODIFY}} (open the menu under the group name)

{{show:surf.extend}}

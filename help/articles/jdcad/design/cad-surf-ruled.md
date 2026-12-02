---
program: jdcad
area: DESIGN
kind: command
commands: [surf.ruled]
keywords: [ruled surface, strip, flange surface, draft wall]
related: [cad-guide-surfaces, cad-surf-extend]
order: 405
---

# Ruled

Ruled grows a strip off edges: tangent to the face the edge belongs to, square to it, or along a direction you pick.

## How to use it
1. Click **Ruled** under **CREATE** in the SURFACE tab.
2. Click the edges.
3. Pick the **Type**, type the **Distance** and the **Angle**.
4. Click **OK**.

## Options
- **Edges**: edges of surfaces or solids.
- **Type**: Tangent (on from the face past the edge), Normal (square to the face) or Direction (along the picked direction).
- **Distance**: how wide the strip is.
- **Angle**: Tangent and Normal: the strip turned this far about the edge.
- **Direction**: Direction type: a plane, flat face, axis or straight edge.
- **Flip**: the strip on the other side.
- **Alternate Face**: an edge of a solid has two faces: follow the other one.
- **Operation**: New Body or New Component.

## Where it is
{{ui:DESIGN › SURFACE › CREATE}} (open the menu under the group name)

{{show:surf.ruled}}

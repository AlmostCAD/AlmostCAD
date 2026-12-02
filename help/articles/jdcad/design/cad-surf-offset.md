---
program: jdcad
area: DESIGN
kind: command
commands: [surf.offset]
keywords: [offset surface, copy face, parallel surface]
related: [cad-guide-surfaces, cad-thicken]
order: 406
---

# Offset (surface)

Offset makes a copy of faces moved out along their normals, as a new surface body. The faces can belong to a surface or a solid.

## How to use it
1. Click **Offset** under **CREATE** in the SURFACE tab.
2. Click the faces.
3. Type the **Offset Distance**; tick **Flip Direction** to go the other way.
4. Click **OK**.

## Options
- **Faces**: faces of surfaces or solids.
- **Offset Distance**: how far the copy is moved along the faces' normals.
- **Flip Direction**: the other side.
- **Operation**: New Body or New Component.

## Tips
- Faces that meet at a sharp edge are carried on to meet again in the copy.
- A round face offset inward past its radius is refused: try a smaller distance.

## Where it is
{{ui:DESIGN › SURFACE › CREATE}} (open the menu under the group name)

{{show:surf.offset}}

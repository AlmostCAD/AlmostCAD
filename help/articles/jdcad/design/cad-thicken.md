---
program: jdcad
area: DESIGN
kind: command
commands: [thicken]
keywords: [offset face to solid, skin, pad on face, grow face, liner, wear plate, surface to solid, thicken surface]
related: [cad-shell, cad-presspull, cad-guide-patterns-pipes-construction, cad-guide-surfaces]
order: 36
---
# Thicken

Thicken grows faces of a body into a solid of a thickness: a wear plate on a face, a skin round a pipe.

## How to use it
1. Click **Thicken** (open the menu under **CREATE**).
2. Click the faces.
3. Type the **Thickness**, pick the **Direction** and the **Operation**, and click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Faces | Faces of a body, flat or curved. |
| Thickness | Starts at 1/8 in. |
| Direction | **One Side** (starts here) grows out from the body; **Flip Direction** grows it into the body. **Symmetric** grows half each way. |
| Operation | **New Body** (starts here), **Join** (onto the body the faces are on) or **New Component**. |

## Thickening a surface
Faces of a surface body are thickened together, as one wall with no seams between the faces. One Side grows toward the surface's front (its body color; the back is drawn tan), **Flip** toward its back. The wall keeps the surface's own shapes (a round bend stays round), so it can be made sheet metal with [Convert to Sheet Metal](cmd:sm.convert) and its flat pattern counts the bend allowance.

## Where it is
{{ui:DESIGN › SOLID › CREATE}} and {{ui:DESIGN › SURFACE › MODIFY}} (open the menu under the group name)

{{show:thicken}}

---
program: jdcad
area: DESIGN
kind: command
commands: [mesh.planeCut]
keywords: [cut mesh, trim mesh, split mesh, too big for the bed, dowel pins, alignment pins]
related: [cad-guide-mesh-tools, cad-mesh-convert, cad-insert-mesh]
order: 210
---
# Plane Cut

Plane Cut cuts a mesh body with a plane. Trim keeps the side away from the plane's arrow; Split keeps both halves as bodies. The cut is filled flat so each half stays closed, and a split can have dowel pin pockets in both halves, with the pins made as bodies, to print a part in pieces and glue it back true.

## How to use it
1. Click **Plane Cut**, or right-click a mesh body and pick **Plane Cut…**.
2. Pick the mesh bodies, then the **Cut Plane** (an origin plane or a construction plane).
3. Set **Offset**, **Cut Type** and the pins, look at the preview, and click **OK**.
4. To change it later, double-click the step on the timeline (or right-click it and pick **Edit Feature**): the dialog opens with its plane, Cut Type and pins as they were.

## Options
- **Offset**: the cut moved along the plane's normal. The first value is 0.
- **Flip**: keep the other side (Trim), or swap which half keeps the body's name (Split).
- **Cut Type**: **Trim** (the first choice) or **Split**.
- **Fill the Cut**: the cut closed flat. On at first.
- ALIGNMENT PINS (Split only): **Pins** (0, the first value, is none), **Pin Diameter** (1/4 in), **Pin Depth** into each half (1/2 in), **Pin Clearance** round the pin on the radius (0.006 in). The pins are placed where the cut has the most room, apart from each other.
- **Preview**: shows the result while the dialog is open. Off at first for a mesh of more than 200,000 triangles.

## When it refuses
- Pins with Fill the Cut off: "Alignment pins sit in the cut faces: turn on Fill the Cut".
- A plane that misses the body warns "the plane does not cut it".
- Fewer pins than asked fit: the step says how many fit (a pin needs its diameter of wall round it).
- Trim with nothing on the kept side: "Flip keeps the other side".

## Tips
- PRINT's Split for Bed makes this cut for you on a part bigger than the printer's bed.

## Where it is
{{ui:DESIGN › MESH › MODIFY}}

{{show:mesh.planeCut}}

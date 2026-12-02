---
program: jdcad
area: DESIGN
kind: command
commands: [plane.offset]
keywords: [construction plane, work plane, datum plane, offset from face, plane at distance, reference plane]
related: [cad-plane-angle, cad-plane-mid, cad-sketch-create, cad-loft]
order: 70
---
# Offset Plane

Offset Plane makes a new plane a set distance away from a plane or a flat face. You can sketch on it, mirror about it or loft between planes.

## How to use it
1. Click **Offset Plane**.
2. Click an origin plane or a flat face in the **Plane** box.
3. Type the **Distance**. It starts at 6 in.
4. Click **OK**.

## Tips
- The origin planes and axes show while this dialog is open, so they are easy to click.
- Use it to sketch in the middle of a part, or to set the height of a loft shape.
- Use the planes you make as the plane in [Create Sketch](cmd:sketch.create) or [Mirror](cmd:mirror).
- Type a name from [Change Parameters](cmd:parameters) to change the distance later from one place.

## Where it is
{{ui:DESIGN › SOLID › CONSTRUCT}}

{{show:plane.offset}}

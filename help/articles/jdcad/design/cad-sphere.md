---
program: jdcad
area: DESIGN
kind: command
commands: [sphere]
keywords: [ball, round ball, globe, spherical, dome]
related: [cad-torus, cad-box, cad-cylinder, cad-point-vertex]
order: 28
---
# Sphere

Sphere makes a ball of a diameter, centered on a plane.

## How to use it
1. Click **Sphere** (open the menu under **CREATE**).
2. The **Plane** starts as the XY plane (the active component's). Click another plane or a flat face to change it.
3. Click a **Center Point** if you want the ball somewhere else than the plane's origin.
4. Type the **Diameter**, pick the **Operation** and click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Plane | The plane the ball's center is on. |
| Center Point | Optional: a sketch point, a body corner or a construction point. The center goes onto the plane right under it. With none, the center is the plane's origin (a face's middle when the plane is a face). |
| Diameter | Starts at 2 in. |
| Operation | **Join**, **Cut**, **Intersect**, **New Body** or **New Component**. Starts at **Join** once the design has a body, else **New Body**. |

## Where it is
{{ui:DESIGN › SOLID › CREATE}} (open the menu under the group name)

{{show:sphere}}

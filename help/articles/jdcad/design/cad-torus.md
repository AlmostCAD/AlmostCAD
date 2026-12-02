---
program: jdcad
area: DESIGN
kind: command
commands: [torus]
keywords: [ring, donut, o-ring, round ring, toroid]
related: [cad-sphere, cad-coil, cad-pipe]
order: 29
---
# Torus

Torus makes a ring of round section on a plane.

## How to use it
1. Click **Torus** (open the menu under **CREATE**).
2. The **Plane** starts as the XY plane. Click another plane or a flat face to change it, and a **Center Point** if you want one.
3. Type **Diameter 1** (round the ring) and **Diameter 2** (the tube across).
4. Pick the **Position** and the **Operation**, and click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Plane | The plane the ring lies on. |
| Center Point | Optional, as in Sphere: the ring's center goes onto the plane under it. |
| Diameter 1 | Round the ring. Starts at 4 in. |
| Diameter 2 | The tube across. Starts at 1 in. |
| Position | Whether Diameter 1 is the ring's **Inside**, its middle (**On Center**, starts here) or its **Outside**. |
| Operation | **Join**, **Cut**, **Intersect**, **New Body** or **New Component**. Starts at **Join** once the design has a body, else **New Body**. |

## Tips
- If the tube would run into itself, the step says "Diameter 2 is too big for Diameter 1": make Diameter 1 larger or Diameter 2 smaller.

## Where it is
{{ui:DESIGN › SOLID › CREATE}} (open the menu under the group name)

{{show:torus}}

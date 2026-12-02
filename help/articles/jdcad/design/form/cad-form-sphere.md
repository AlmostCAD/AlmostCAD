---
program: jdcad
area: DESIGN
kind: command
commands: [form.sphere]
keywords: [sphere, ball, globe]
related: [cad-guide-freeform, cad-form-create]
order: 60
---
# Sphere

Sphere adds a ball of faces to the form, with a point at each pole.

## How to use it
1. Click **Sphere** (open the menu under **CREATE**).
2. Pick a **Plane** (an origin plane, a construction plane or a flat face; XY to start), then type **Center X** and **Center Y** on it, or click the canvas where the center goes.
3. Type the diameter and face counts.
4. Click **OK**.

The sphere stands on the plane: the middle of its base is at the center you give, and it rises from there along the plane's normal. Every FORM shape (Box, Plane, Cylinder, Sphere, Torus, Quadball) follows this one rule. A sphere of diameter 4 in on XY at 0, 0 spans 4 x 4 x 4 in, from Z 0 to Z 4.

## Options
| Option | What it does |
| --- | --- |
| Diameter | Of the smooth surface: the finished body is this size across every way. 4 in to start. 0 or less is refused ("Diameter must be greater than zero"). |
| Longitude Faces | Faces round it. 8 to start; fewer than 3 become 3. |
| Latitude Faces | Faces pole to pole. 4 to start; fewer than 2 become 2. |
| Symmetry | **None** or **Circular** (round its poles). |

## Where it is
{{ui:DESIGN › FORM › CREATE}}

{{show:form.sphere}}

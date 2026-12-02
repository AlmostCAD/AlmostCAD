---
program: jdcad
area: DESIGN
kind: command
commands: [form.box]
keywords: [box, cube, block]
related: [cad-guide-freeform, cad-form-create]
order: 60
---
# Box

Box adds a box of faces to the form: its length, width and height, and how many faces along each.

## How to use it
1. Click **Box** (open the menu under **CREATE**).
2. Pick a **Plane** (an origin plane, a construction plane or a flat face; XY to start), then type **Center X** and **Center Y** on it, or click the canvas where the center goes.
3. Type the sizes and the face counts.
4. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Length, Width, Height | The size of the box of faces. 4 in each to start. |
| Length Faces, Width Faces, Height Faces | How many faces along each side. 2 each to start. |
| Symmetry | **None**, or **Mirror**: then **Length Symmetry**, **Width Symmetry** and **Height Symmetry** say which planes through the shape's center it mirrors across. A change on one side is then made on the other. |

## Where it is
{{ui:DESIGN › FORM › CREATE}}

{{show:form.box}}

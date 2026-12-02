---
program: jdcad
area: DESIGN
kind: command
commands: [form.torus]
keywords: [torus, ring, donut]
related: [cad-guide-freeform, cad-form-create]
order: 60
---
# Torus

Torus adds a ring of faces to the form.

## How to use it
1. Click **Torus** (open the menu under **CREATE**).
2. Pick a **Plane** (an origin plane, a construction plane or a flat face; XY to start), then type **Center X** and **Center Y** on it, or click the canvas where the center goes.
3. Type the two diameters and the face counts.
4. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Diameter 1 | Round the ring, to the middle of the tube. 6 in to start. |
| Diameter 2 | The tube across. 2 in to start; it must be less than Diameter 1. |
| Diameter Faces | Faces round the ring. 8 to start. |
| Ring Faces | Faces round the tube. 6 to start. |
| Symmetry | **None** or **Circular**. |

## Where it is
{{ui:DESIGN › FORM › CREATE}}

{{show:form.torus}}

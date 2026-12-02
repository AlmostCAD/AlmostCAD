---
program: jdcad
area: DESIGN
kind: command
commands: [form.plane]
keywords: [plane, sheet, flat, surface]
related: [cad-guide-freeform, cad-form-create]
order: 60
---
# Plane

Plane adds a flat sheet of faces to the form: an open form, with open edges all round.

## How to use it
1. Click **Plane** (open the menu under **CREATE**).
2. Pick a **Plane** (an origin plane, a construction plane or a flat face; XY to start), then type **Center X** and **Center Y** on it, or click the canvas where the center goes.
3. Type the sizes and the face counts.
4. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Length, Width | The size of the sheet. 6 in by 4 in to start. |
| Length Faces, Width Faces | Faces along each side. 4 each to start. |
| Symmetry | **None** or **Mirror** (Length Symmetry, Width Symmetry). |

## Making it a body
A sheet has open edges, so Finish Form makes it a surface body. For a solid, give it a thickness with [Thicken](cmd:form.thicken) first.

## Where it is
{{ui:DESIGN › FORM › CREATE}}

{{show:form.plane}}

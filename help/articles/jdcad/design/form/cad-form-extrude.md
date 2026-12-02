---
program: jdcad
area: DESIGN
kind: command
commands: [form.extrude]
keywords: [extrude, from sketch, curves]
related: [cad-guide-freeform, cad-form-create]
order: 60
---
# Extrude

Extrude pushes sketch curves (or edges) straight out into a strip of faces: an open form.

## How to use it
1. Click **Extrude** (open the menu under **CREATE**).
2. Pick the curves in each box.
3. Type the counts.
4. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Profile | Sketch curves or edges in one chain. |
| Distance | How far, square to the sketch. 2 in to start. |
| Faces | Faces along the curve. 4 to start. |
| Distance Faces | Faces along the distance. 1 to start. |

## Open forms
A strip or tube of faces has open edges, so Finish Form makes it a surface body. For a solid, close it (Fill Hole) or give it a thickness (Thicken) first.

## Where it is
{{ui:DESIGN › FORM › CREATE}}

{{show:form.extrude}}

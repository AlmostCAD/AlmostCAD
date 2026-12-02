---
program: jdcad
area: DESIGN
kind: command
commands: [form.revolve]
keywords: [revolve, from sketch, curves]
related: [cad-guide-freeform, cad-form-create]
order: 60
---
# Revolve

Revolve turns sketch curves about an axis into a ring of faces.

## How to use it
1. Click **Revolve** (open the menu under **CREATE**).
2. Pick the curves in each box.
3. Type the counts.
4. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Profile | Sketch curves or edges in one chain. |
| Axis | An origin axis, a sketch line or a straight edge. |
| Angle | 360 deg to start (a full ring). |
| Faces | Faces along the curve. 4 to start. |
| Revolve Faces | Faces round the axis. 8 to start. |

## Open forms
A strip or tube of faces has open edges, so Finish Form makes it a surface body. For a solid, close it (Fill Hole) or give it a thickness (Thicken) first.

## Where it is
{{ui:DESIGN › FORM › CREATE}}

{{show:form.revolve}}

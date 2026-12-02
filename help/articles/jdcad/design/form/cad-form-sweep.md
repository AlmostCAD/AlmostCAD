---
program: jdcad
area: DESIGN
kind: command
commands: [form.sweep]
keywords: [sweep, from sketch, curves]
related: [cad-guide-freeform, cad-form-create]
order: 60
---
# Sweep

Sweep carries a profile curve along a path into a tube or strip of faces.

## How to use it
1. Click **Sweep** (open the menu under **CREATE**).
2. Pick the curves in each box.
3. Type the counts.
4. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Profile | The section: sketch curves in one chain. |
| Path | Sketch curves or edges in one chain. |
| Faces | Faces round the profile. 4 to start. |
| Path Faces | Faces along the path. 6 to start. |

## Open forms
A strip or tube of faces has open edges, so Finish Form makes it a surface body. For a solid, close it (Fill Hole) or give it a thickness (Thicken) first.

## Where it is
{{ui:DESIGN › FORM › CREATE}}

{{show:form.sweep}}

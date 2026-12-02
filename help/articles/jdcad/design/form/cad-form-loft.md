---
program: jdcad
area: DESIGN
kind: command
commands: [form.loft]
keywords: [loft, from sketch, curves]
related: [cad-guide-freeform, cad-form-create]
order: 60
---
# Loft

Loft makes faces through two or more curves, in the order you pick them.

## How to use it
1. Click **Loft** (open the menu under **CREATE**).
2. Pick the curves in each box.
3. Type the counts.
4. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Profiles | Two or more curves, each one a section; all open or all closed. |
| Faces | Faces along each section. 4 to start. |
| Faces Between | Rows of faces between each two sections. 2 to start. |

## Open forms
A strip or tube of faces has open edges, so Finish Form makes it a surface body. For a solid, close it (Fill Hole) or give it a thickness (Thicken) first.

## Where it is
{{ui:DESIGN › FORM › CREATE}}

{{show:form.loft}}

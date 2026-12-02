---
program: jdcad
area: DESIGN
kind: command
commands: [form.bridge]
keywords: [bridge, connect, join openings]
related: [cad-guide-freeform, cad-form-create]
order: 60
---
# Bridge

Bridge joins two runs of open edges (or two patches of faces, which are taken out first) with faces.

## How to use it
1. Click **Bridge** (open the menu under **MODIFY**).
2. Pick **Side One**, then **Side Two**.
3. Set **Faces**.
4. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Side One, Side Two | A run of open edges, or faces. Both sides need the same number of points, and both open runs or both closed loops. |
| Faces | Rows of faces across the bridge. 1 to start. |

## Where it is
{{ui:DESIGN › FORM › MODIFY}}

{{show:form.bridge}}

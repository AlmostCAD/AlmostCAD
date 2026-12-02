---
program: jdcad
area: DESIGN
kind: command
commands: [form.bevel]
keywords: [bevel, chamfer edge, firm edge]
related: [cad-guide-freeform, cad-form-create]
order: 60
---
# Bevel Edge

Bevel Edge opens edges into a strip of faces either side of where they were: a firmer, rounded edge.

## How to use it
1. Pick edges (in chains: a vertex may have two of them).
2. Click **Bevel Edge** (open the menu under **MODIFY**).
3. Set **Bevel Location** and **Segments**.
4. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Edges | Edges with a face each side. |
| Bevel Location | How far toward the next edges the strip's sides go, 0 to 1. 0.25 to start. |
| Segments | Rows of faces across the strip. 1 to start. |

## Where it is
{{ui:DESIGN › FORM › MODIFY}}

{{show:form.bevel}}

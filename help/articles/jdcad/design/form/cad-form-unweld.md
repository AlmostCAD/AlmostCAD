---
program: jdcad
area: DESIGN
kind: command
commands: [form.unweld]
keywords: [unweld, split, cut open, separate]
related: [cad-guide-freeform, cad-form-create]
order: 60
---
# Unweld Edges

Unweld Edges cuts the form open along edges: the faces each side get vertices of their own.

## How to use it
1. Pick edges: a loop (double-click an edge), or edges that run to an open edge.
2. Click **Unweld Edges** (open the menu under **MODIFY**).
3. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Edges | The edges to cut along. |

## When it says no
"The edges picked do not cut the form open": a single edge inside the form cuts nothing. Pick a loop, or a run reaching an open edge.

## Where it is
{{ui:DESIGN › FORM › MODIFY}}

{{show:form.unweld}}

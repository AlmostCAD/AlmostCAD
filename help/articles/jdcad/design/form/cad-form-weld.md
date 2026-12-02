---
program: jdcad
area: DESIGN
kind: command
commands: [form.weld]
keywords: [weld, merge vertices, join]
related: [cad-guide-freeform, cad-form-create]
order: 60
---
# Weld Vertices

Weld Vertices makes vertices one.

## How to use it
1. Pick two or more vertices (Shift adds).
2. Click **Weld Vertices** (open the menu under **MODIFY**).
3. Pick the **Weld Mode**.
4. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Vertices | The vertices to make one. |
| Weld Mode | **Vertex to Midpoint**: at their middle. **Vertex to Vertex**: onto the last one picked. **Weld Within Tolerance**: every two closer than the tolerance. |
| Tolerance | For Weld Within Tolerance. 0.05 in to start. |

## Where it is
{{ui:DESIGN › FORM › MODIFY}}

{{show:form.weld}}

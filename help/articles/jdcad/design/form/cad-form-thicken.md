---
program: jdcad
area: DESIGN
kind: command
commands: [form.thicken]
keywords: [thicken, shell, wall thickness, solid from surface]
related: [cad-guide-freeform, cad-form-create]
order: 60
---
# Thicken

Thicken gives an open form a thickness: a copy along its normals, joined round its open edges.

## How to use it
1. Click **Thicken** (open the menu under **MODIFY**).
2. Type the **Thickness**.
3. Pick the **Thickness Type** and **Direction**.
4. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Thickness | 1/4 in to start. |
| Thickness Type | **Sharp**: the rims creased. **Soft**: rounded rims. |
| Direction | **Outside**, **Inside** or **Both Sides** of the form. |

## When it says no
"The form is closed already": a closed form is a solid; Thicken is for open forms.

## Where it is
{{ui:DESIGN › FORM › MODIFY}}

{{show:form.thicken}}

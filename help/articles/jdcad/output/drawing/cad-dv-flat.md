---
program: jdcad
area: DRAWING
kind: command
commands: [dv.flat]
keywords: [flat pattern, unfolded, blank, developed, bend lines, sheet metal flat, laser flat]
related: [cad-dv-blank, cad-guide-drawing-views, cad-dw-exportdxf]
order: 50
---
# Flat Pattern View

Flat Pattern View puts the flat blank of a sheet metal part on the sheet, with its bend lines and bend notes.

## How to use it
1. Click **Flat Pattern View**. The FLAT PATTERN VIEW box opens.
2. Pick the **Body**. The one you selected in DESIGN is picked for you.
3. Set **Rotate**, **Scale**, **Bend notes** and **Label**.
4. Click on the sheet to place the view. Click again to move it.
5. Click **OK**.

If the box shows a red message, the part could not be unfolded. The message says why.

## Options
| Option | What it does |
| --- | --- |
| Body | Which sheet metal body to flatten. |
| Rotate | 0, 90, 180 or 270 degrees. |
| Scale | The scale of the view. |
| Bend notes | Writes a note at each bend line: UP or DN, the angle and the radius, like UP 90° R0.0625. |
| Label | The name under the view. It starts as FLAT PATTERN. |

## Tips
- This is for sheet metal bodies. For a duct fitting use [Duct Flat Patterns View](cmd:dv.blank).
- If the design has no sheet metal bodies, you get "No sheet metal bodies in the design".
- A flat pattern view has no projected views.
- To cut the blank, send the flat pattern DXF instead. See [exporting](help:cad-guide-files-insert-export).

## Where it is
{{ui:DRAWING › DRAWING › CREATE}} (in the group's menu)

{{show:dv.flat}}

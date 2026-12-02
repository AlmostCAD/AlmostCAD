---
program: jdcad
area: DESIGN
kind: command
commands: [sk.fillet]
keywords: [round corner, radius corner, corner radius, sketch round]
related: [cad-fillet, cad-sk-arc3, cad-sk-trim]
order: 130
---
# Sketch Fillet

Sketch Fillet rounds the corner between two lines with an arc.

## How to use it
1. In a sketch, click **Sketch Fillet**. The prompt reads "Select two lines at a corner. Type the radius".
2. A **Radius** box follows the cursor. It starts at 1/4 in, or at the last radius you used. Type a different radius if you want.
3. Click the two lines that meet at the corner. The corner is rounded and the radius becomes a dimension.

The tool stays on, so you can keep clicking pairs of lines to round more corners.

## Tips
- The first fillet gets a radius dimension. The next ones in the same run get an **Equal** constraint to the first, so one dimension controls them all.
- Only lines work. An arc or a circle is not picked. The two lines must meet at a corner, or AlmostCAD says "Lines must share a corner". If the radius is too big for the lines, it says "Radius too large".
- To round the edge of a solid, use [Fillet](cmd:fillet) in the SOLID tab.

## Where it is
{{ui:DESIGN › SKETCH › MODIFY}}

{{show:sk.fillet}}

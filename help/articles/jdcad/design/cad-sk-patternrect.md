---
program: jdcad
area: DESIGN
kind: command
commands: [sk.patternRect]
keywords: [linear array, rectangular array, row of holes, hole row, repeat, sketch pattern]
related: [cad-sk-patterncirc, cad-pattern-rect]
order: 127
---
# Rectangular Pattern (sketch)

Sketch Rectangular Pattern repeats sketch curves in a straight row, like a row of holes.

## How to use it
1. In a sketch, open the menu under **CREATE** and click **Rectangular Pattern**. The prompt reads "Select objects, then click a line for the direction. Type quantity and spacing".
2. Click the curves to repeat.
3. Type the **Quantity** (starts at 3), press {{key:Tab}}, then type the **Spacing** (starts at 1 in).
4. Click a line that points the way you want the row to go.

## Options
| Box | What it does |
| --- | --- |
| Quantity | How many in all, including the first. Starts at 3. At least 2. |
| Spacing | The distance between copies. Starts at 1 in. |

## Tips
- The row runs along the line you click. It goes toward the end of the line that is nearer to your click, so click near the end you want it to run toward.
- The direction line can be a construction line.
- For solid bodies, use [Rectangular Pattern](cmd:pattern.rect) in the SOLID tab.

## Where it is
{{ui:DESIGN › SKETCH › CREATE}} (open the menu under the group name)

{{show:sk.patternRect}}

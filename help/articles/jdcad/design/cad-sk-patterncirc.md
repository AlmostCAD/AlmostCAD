---
program: jdcad
area: DESIGN
kind: command
commands: [sk.patternCirc]
keywords: [circular array, polar array, bolt circle, hole circle, radial pattern, sketch pattern]
related: [cad-sk-patternrect, cad-pattern-circ, cad-sk-point]
order: 126
---
# Circular Pattern (sketch)

Sketch Circular Pattern repeats sketch curves around a center point, like holes on a bolt circle.

## How to use it
1. In a sketch, open the menu under **CREATE** and click **Circular Pattern**. The prompt reads "Select objects, then click the center point. Type the quantity".
2. Click the curves to repeat.
3. Type the **Quantity** (it starts at 6). Press {{key:Tab}} to go to **Angle**. It starts at 360 deg.
4. Click the center point. It must be a sketch point, such as the origin or a point you placed.

## Options
| Box | What it does |
| --- | --- |
| Quantity | How many copies in all, including the first. Starts at 6. At least 2. |
| Angle | The angle the copies are spread over. 360 deg goes all the way around. |

## Tips
- Put a [Point](cmd:sk.point) where the center goes before you start.
- To spread bolt holes on a circle, draw one hole, draw a construction circle for the bolt circle and then run the pattern.
- For solid bodies, use [Circular Pattern](cmd:pattern.circ) in the SOLID tab.

## Where it is
{{ui:DESIGN › SKETCH › CREATE}} (open the menu under the group name)

{{show:sk.patternCirc}}

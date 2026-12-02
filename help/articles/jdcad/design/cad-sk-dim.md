---
program: jdcad
area: DESIGN
kind: command
commands: [sk.dim]
keywords: [dimension, smart dimension, size, driven dimension, reference dimension, D key, fully defined]
related: [cad-guide-sketching, cad-guide-parameters, cad-sk-line, cad-sk-c-fix]
order: 112
---
# Sketch Dimension

Sketch Dimension sets the size of a line, circle or arc, or the distance or angle between things, and keeps it that size.

## How to use it
1. In a sketch, click **Sketch Dimension** or press {{key:D}}. The prompt reads "Select geometry to dimension, then click to place the dimension".
2. Click the geometry to measure. The pick decides what you get (below).
3. Click where the dimension text goes. A box opens on the number.
4. Type the size and press {{key:Enter}}. You can type fractions (3 1/2) or an expression.

## The dimension shows while you move
After you pick, the dimension a click would make follows the cursor, drawn the way the finished one will look, with its value. A level (horizontal) distance is drawn in red, a plumb (vertical) one in green, and any other in the dimension color. Move the cursor above or below two points for the red one, or to the side for the green one.

## What you get from your picks
| You pick | You get |
| --- | --- |
| One line | Its length |
| One circle | Its diameter |
| One arc | Its radius |
| Two points | The distance. Put the text above or below for a level distance, or to the side for a plumb distance. Put it between for a straight-line distance. |
| A point and a line | The distance from the point to the line |
| Two lines | The angle between them, or the gap if they are parallel |
| Two circles or arcs | The distance between their centers |
| A circle or arc and a point or line | The distance from its center |

## Changing a dimension later
Double-click the number, type a new value and press {{key:Enter}}. {{key:Esc}} cancels. If the sketch cannot hold that size, AlmostCAD says "That value cannot be solved with the current constraints" and keeps the old one.

## Tips
- A dimension that would over-constrain the sketch is added as a driven (reference) dimension, shown in parentheses. AlmostCAD says "This dimension would over-constrain the sketch, so it was added as a driven (reference) dimension." It shows the size but does not control it.
- Type a name from [Change Parameters](cmd:parameters) to drive a size from a parameter. The dimension then shows **fx:**.
- Add dimensions until the geometry turns black (white on the dark theme). That means fully defined.

## Where it is
{{ui:DESIGN › SKETCH › CREATE}} · key {{key:D}}

{{show:sk.dim}}

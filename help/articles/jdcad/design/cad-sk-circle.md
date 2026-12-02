---
program: jdcad
area: DESIGN
kind: command
commands: [sk.circle]
keywords: [circle, hole circle, round, diameter circle, center diameter circle, C key]
related: [cad-sk-circle2, cad-sk-circle3, cad-sk-dim, cad-hole]
order: 114
---
# Center Diameter Circle

Center Diameter Circle draws a circle from its center point and its diameter.

## How to use it
1. In a sketch, click **Center Diameter Circle** or press {{key:C}}.
2. Click where the center goes.
3. Move the cursor out and click to set the size. A box shows the **Diameter** as you move.

## Typing a size
After the first click, type a number to fill the **Diameter** box. Press {{key:Enter}} to place the circle. The typed size becomes a diameter dimension on the circle.

## Tips
- Click the center on a point to line the circle up with it. Click on the origin to center it there.
- For holes, draw the circle, then [Extrude](cmd:extrude) it as a cut. Or put a sketch point where the hole goes and use [Hole](cmd:hole).
- If you know two points across the circle, use [2-Point Circle](cmd:sk.circle2).

## Where it is
{{ui:DESIGN › SKETCH › CREATE}} · key {{key:C}}

{{show:sk.circle}}

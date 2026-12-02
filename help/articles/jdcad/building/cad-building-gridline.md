---
program: jdcad
area: BUILDING
kind: command
commands: [building.gridLine]
keywords: [grid, column line, grid bubble, axis]
related: [cad-guide-building-draw, cad-building-grid]
order: 192
---
# Grid Line

Draws a grid line: a lettered or numbered line the walls snap to.

## How to use it
1. Click {{ui:BUILDING › DRAW › GRID}}, or type {{key:G}} then {{key:D}}.
2. The **Label** starts on the next letter (A, B, C ... Z, then AA), or the next number when the last label is a number. Type your own, or clear it and the line takes the next one.
3. Click where the line starts, then where it ends. Or type a length and press {{key:Enter}}.
4. Keep clicking for more lines. {{key:Esc}} leaves the tool.

The line comes onto level or plumb by itself when you are close (red or green, with its symbol, a dashed line running on, the **Length** box on a dimension and the **Angle** box on an arc). {{key:Alt}} turns that off. {{key:Shift}} keeps the line straight. The line shows a bubble with its label in the plan. Walls snap to grid lines and to their crossings. This is different from [Grid](cmd:building.grid) in the SHOW group, which shows or hides the lines.

## Where it is
{{ui:BUILDING › DRAW › GRID}} · key {{key:G}} {{key:D}}

{{show:building.gridLine}}

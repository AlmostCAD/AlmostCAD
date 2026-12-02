---
program: jdcad
area: DESIGN
kind: command
commands: [sk.polygonIn]
keywords: [inscribed polygon, hexagon, across corners, polygon corners]
related: [cad-sk-polygon, cad-sk-dim]
order: 121
---
# Inscribed Polygon

Inscribed Polygon draws a polygon with equal sides whose corners sit on a circle you size. The diameter is across the corners.

## How to use it
1. In a sketch, click **Inscribed Polygon**. It is in the menu under **CREATE** in the SKETCH tab.
2. Click the center.
3. Move the cursor and click a corner. This sets the size and the turn of the polygon.
4. Before you click, type the number of sides. It starts at 6. The most it takes is 64.

## Typing a size
Two boxes follow the cursor: **Sides** and **Diameter**. Type the sides, press {{key:Tab}}, then type the diameter. Press {{key:Enter}} to place the polygon. The diameter is the distance across the corners.

## What it adds for you
Equal constraints on the sides, and a dashed circle with every corner tied to it. The typed diameter becomes a dimension on that circle.

## Tips
- When the size you know is across flats, use [Circumscribed Polygon](cmd:sk.polygon).
- A triangle is 3 sides. A square turned 45 degrees is 4 sides.

## Where it is
{{ui:DESIGN › SKETCH › CREATE}} (open the menu under the group name)

{{show:sk.polygonIn}}

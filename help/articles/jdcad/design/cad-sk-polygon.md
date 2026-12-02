---
program: jdcad
area: DESIGN
kind: command
commands: [sk.polygon]
keywords: [hexagon, octagon, pentagon, polygon, hex, circumscribed, across flats]
related: [cad-sk-polygonin, cad-sk-dim]
order: 120
---
# Circumscribed Polygon

Circumscribed Polygon draws a polygon with equal sides around a center. The sides touch a circle you size. The diameter is across the flats.

## How to use it
1. In a sketch, click **Circumscribed Polygon**.
2. Click the center.
3. Move the cursor and click a point to set the size and the turn of the polygon.
4. Before you click, type the number of sides. It starts at 6. The most it takes is 64.

## Typing a size
Two boxes follow the cursor: **Sides** and **Diameter**. Type the sides, press {{key:Tab}}, then type the diameter. Press {{key:Enter}} to place the polygon. The diameter you type is the distance across the flats (side to side), like a wrench size on a hex.

## What it adds for you
Equal constraints on the sides, and a dashed circle in the middle that every side is tangent to. The typed diameter becomes a dimension on that circle.

## Tips
- For a hex nut or a hex head, use this tool when the size you know is across flats.
- When the size you know is corner to corner, use [Inscribed Polygon](cmd:sk.polygonIn).

## Where it is
{{ui:DESIGN › SKETCH › CREATE}}

{{show:sk.polygon}}

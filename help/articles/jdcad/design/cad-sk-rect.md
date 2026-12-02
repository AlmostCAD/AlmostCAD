---
program: jdcad
area: DESIGN
kind: command
commands: [sk.rect]
keywords: [rectangle, box, square, two point rectangle, 2 point rectangle, R key]
related: [cad-sk-rectcenter, cad-sk-rect3, cad-sk-dim, cad-guide-sketching]
order: 111
---
# 2-Point Rectangle

2-Point Rectangle draws a level rectangle from two opposite corners.

## How to use it
1. In a sketch, click **2-Point Rectangle** or press {{key:R}}.
2. Click one corner.
3. Move the cursor and click the opposite corner. The rectangle is made.

## Typing a size
After the first click, two boxes follow the cursor: **Width** and **Height**. Type a number for Width, press {{key:Tab}}, type Height, then press {{key:Enter}}. The sizes you type become dimensions on the sides, so the rectangle stays that size. Fractions work, like 6 1/2.

The rectangle goes toward the side of the first corner where the cursor is. Move the cursor to the side you want before you press {{key:Enter}}.

## What it adds for you
Four lines, with horizontal constraints on the top and bottom and vertical constraints on the sides. If you click on an existing point for a corner, the rectangle ties to that point.

## Tips
- To dimension the corners from the center instead, use [Center Rectangle](cmd:sk.rectCenter).
- For a rectangle at an angle, use [3-Point Rectangle](cmd:sk.rect3).
- A rectangle is a closed shape, so you can use [Extrude](cmd:extrude) on it right away.

## Where it is
{{ui:DESIGN › SKETCH › CREATE}} · key {{key:R}}

{{show:sk.rect}}

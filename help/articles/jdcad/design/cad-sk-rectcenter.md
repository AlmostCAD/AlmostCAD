---
program: jdcad
area: DESIGN
kind: command
commands: [sk.rectCenter]
keywords: [center rectangle, centre rectangle, rectangle from center, centered rectangle]
related: [cad-sk-rect, cad-sk-rect3, cad-guide-sketching]
order: 113
---
# Center Rectangle

Center Rectangle draws a level rectangle from its center point out to one corner.

## How to use it
1. In a sketch, click **Center Rectangle**. It is in the menu under **CREATE** in the SKETCH tab.
2. Click where the center goes. Click on the origin to center the rectangle on it.
3. Move the cursor and click a corner. The rectangle is made around the center.

## Typing a size
Two boxes follow the cursor: **Width** and **Height**. They are the full width and full height of the rectangle, not half. Type Width, press {{key:Tab}}, type Height, then press {{key:Enter}}. The typed sizes become dimensions.

## What it adds for you
Four lines, level and plumb. It also draws two dashed corner-to-corner lines, with the center point tied to the middle of both. Those construction lines keep the rectangle centered when you change its size.

## Tips
- This is the way to make a plate centered on the origin, so it is centered on the part later.
- The two dashed lines are construction lines. They do not make a shape you can extrude.

## Where it is
{{ui:DESIGN › SKETCH › CREATE}} (open the menu under the group name)

{{show:sk.rectCenter}}

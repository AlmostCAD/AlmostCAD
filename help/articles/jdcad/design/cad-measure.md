---
program: jdcad
area: DESIGN
kind: command
commands: [measure]
keywords: [distance, dimension check, tape measure, how long, angle between, area, volume, weight, I key, check size]
related: [cad-section, cad-guide-inspect, cad-bom]
order: 80
---
# Measure

Measure tells you the distance, angle, length, radius, area or volume of what you pick. It does not change the model.

## How to use it
1. Click **Measure** or press {{key:I}}. The MEASURE window opens.
2. Click something in the canvas for **Selection 1**. It can be a face, an edge, a corner or a body.
3. Click something else for **Selection 2** if you want the distance or angle between the two.
4. Read the results in the window.
5. Click **Close** when you are done.

## What it tells you
The window shows the rows that fit what you picked.

| Row | What it is |
| --- | --- |
| Distance | Between two picks. The same number in decimal inches is in brackets. |
| ΔX / ΔY / ΔZ | The X, Y and Z parts of that distance. |
| Angle | Between two picks, where there is one. |
| Area | Of a face or a body, in square inches. |
| Length | Of an edge. |
| Radius | Of a round edge or face, with the diameter beside it. |
| Volume | Of a body, in cubic inches. |
| Weight (steel) | Of a body, figured as steel. |
| Size | The length, width and height of a body. |
| Position | Of a corner. |

## Tips
- Hold {{key:Alt}} while you click to pick the whole body instead of a face.
- The weight shown here is always figured as steel, at 0.2836 lb per cubic inch. For the weight of the real material, set a [Physical Material](cmd:material) and right-click the body and pick **Properties**.
- You can measure while you are in a sketch.

## Where it is
{{ui:DESIGN › SOLID › INSPECT}} · key {{key:I}}

{{show:measure}}

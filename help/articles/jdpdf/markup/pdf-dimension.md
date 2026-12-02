---
program: jdpdf
area: MARKUP
kind: command
commands: [dimension]
keywords: [dimension line, measure and label, size callout, aligned dimension]
related: [pdf-m-length, pdf-set-scale, pdf-guide-measuring]
order: 40
---
# Dimension

Draws a dimension line with arrowheads and the real length printed on it.

## How to use it
1. Press {{key:D}}.
2. Click the first point, then the second. Bring the two points close to level or plumb and the line turns red (level) or green (plumb), a dashed line of that color runs on to the edge of the page in sight, and a Horizontal or Vertical symbol shows beside it. Click and it is exact. The length shows on a dimension beside the line, and the angle from level on an arc. Hold {{key:Shift}} to lock 45-degree steps (the guide shows at 0, 90, 180 and 270). Hold {{key:Alt}} to turn snapping and the pull to level or plumb off for the pick.
3. Move the pointer to where the dimension line should sit, off the object, and click.

## Options (Properties panel)
| Option | What it does |
| --- | --- |
| Ends | Arrows, Ticks or Dots. |
| Text size | 6 to 24 pt. |
| Text | Leave empty to print the measured length. Type your own words to print those instead. |
| Use page scale | Appears if the page scale changed after you drew it. |

## Tips
- The red or green shows on screen only. The saved markup keeps its own color.
- The length is read at the page's scale, or at the scale zone the first point is in. With no scale it reads paper inches, so set one first with [Set Scale](cmd:set-scale).
- Double-click a dimension to change its text.
- A dimension is a markup to look at. It is **not** added to the Measure totals. For quantities use [Length](cmd:m-length).

## Where it is
{{ui:MARKUP › SHAPES}} · key {{key:D}}

{{show:dimension}}

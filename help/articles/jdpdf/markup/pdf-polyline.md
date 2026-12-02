---
program: jdpdf
area: MARKUP
kind: command
commands: [polyline]
keywords: [multi segment line, connected lines, path]
related: [pdf-polygon, pdf-m-polylength, pdf-line]
order: 33
---
# Polyline

Draws a line through several points, bending at each click.

## How to use it
1. Press {{key:Shift+L}}.
2. Click each point of the line. Bring a segment close to level or plumb and it turns red (level) or green (plumb), a dashed line of that color runs on to the edge of the page in sight, and a Horizontal or Vertical symbol shows beside it. Click and it is exact.
3. Double-click on the last point, or press {{key:Enter}}, to finish.
4. {{key:Backspace}} takes back the last point. {{key:Esc}} cancels the whole line.

## Tips
- Hold {{key:Shift}} to lock 45-degree steps (the guide shows at 0, 90, 180 and 270). Hold {{key:Alt}} to turn snapping and the pull to level or plumb off for the pick.
- The red or green shows on screen only. The saved markup keeps its own color.
- Double-click the line later, with the Select tool, to add a point. {{key:Ctrl}}+click a point's handle to remove it.
- It marks, it does not measure. To get the length of a run of duct, use [Polylength](cmd:m-polylength).

## Where it is
{{ui:MARKUP › SHAPES}} · key {{key:Shift+L}}

{{show:polyline}}

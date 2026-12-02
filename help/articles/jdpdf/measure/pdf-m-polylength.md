---
program: jdpdf
area: MEASURE
kind: command
commands: [m-polylength]
keywords: [measure run, multi segment length, duct run, total length]
related: [pdf-m-length, pdf-guide-measuring]
order: 58
---
# Polylength

Measures a path that bends, like a duct run, and adds up its length.

## How to use it
1. Make sure the page has a scale.
2. Press {{key:Shift+M}}.
3. Click each point along the run. From the second segment on, the running total stays at the pointer. Bring a segment close to level or plumb and it turns red (level) or green (plumb), a dashed line of that color runs on to the edge of the page in sight, and a Horizontal or Vertical symbol shows beside it. Click and it is exact.
4. Double-click the last point, or press {{key:Enter}}, to finish. {{key:Backspace}} takes back the last point. {{key:Esc}} cancels.

## Tips
- On a page with a scale, the length shows in a bubble on a dimension drawn beside the line, and the angle from level (0 to 180 degrees) in a bubble on an arc, on every segment, level or not. The red or green, the run-on and the symbol are only for level and plumb lines. A segment too short for a dimension keeps its bubble at the pointer.
- Hold {{key:Shift}} to lock 45-degree steps (the guide shows at 0, 90, 180 and 270). Hold {{key:Alt}} to turn snapping and the pull to level or plumb off for the pick.
- Use a different **Subject** for each size or system so the totals are separate.
- Double-click the line later to add a point, or {{key:Ctrl}}+click a grip to remove one.
- Totals are in the [Measurements](cmd:measure-list) panel.

## Where it is
{{ui:MEASURE › MEASURE}} · key {{key:Shift+M}}

{{show:m-polylength}}

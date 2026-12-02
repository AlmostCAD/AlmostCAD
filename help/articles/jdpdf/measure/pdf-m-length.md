---
program: jdpdf
area: MEASURE
kind: command
commands: [m-length]
keywords: [measure distance, linear measurement, run length]
related: [pdf-m-polylength, pdf-set-scale, pdf-guide-measuring, pdf-measure-list]
order: 57
---
# Length

Measures a straight distance on the sheet in real feet and inches.

## How to use it
1. Make sure the page has a scale. See [Set Scale](cmd:set-scale) or [Calibrate](cmd:calibrate).
2. Press {{key:M}}.
3. Click the first point and the second point, or drag from one to the other.
4. Bring the line close to level or plumb and it turns red (level) or green (plumb), a dashed line of that color runs on to the edge of the page in sight, and a Horizontal or Vertical symbol shows beside it. Click and it is exact. Hold {{key:Shift}} to lock 45-degree steps (the guide shows at 0, 90, 180 and 270). Hold {{key:Alt}} to turn snapping and the pull to level or plumb off for the pick.


## Tips
- On a page with a scale, the length shows in a bubble on a dimension drawn beside the line, and the angle from level (0 to 180 degrees) in a bubble on an arc, on every segment, level or not. The red or green, the run-on and the symbol are only for level and plumb lines. A line too short for a dimension keeps its bubble at the pointer.
- With **Snap to Drawing** on, the points jump to the ends and lines of the drawing. See [Snap to Drawing](cmd:snap).
- If the page has no scale, the status bar warns "This page has no scale yet - measuring at full size. Set Scale (MEASURE tab) or Calibrate first." Measurements then read paper size.
- The measurement keeps the scale it was made at. If the first point is inside a [scale zone](cmd:scale-zone), it uses that zone's scale.
- Give the measurement a **Subject** in Properties (for example "24x12 SA"). The [Measurements](cmd:measure-list) totals add up by subject.
- New measurements are blue. Select one to see its **Measurement** value, units and rounding.
- Double-click the button to keep the tool on; press {{key:Esc}} to stop.

## Where it is
{{ui:MEASURE › MEASURE}} · key {{key:M}}

{{show:m-length}}

---
program: suite
area: Reference
kind: guide
keywords: [level, plumb, horizontal, vertical, square, perpendicular, parallel, red line, green line, dashed line, colored lines, inference, inference lines, snap to level, snap to plumb, ortho, angle arc, length dimension, drawing guide, 90 degrees]
related: [cad-sk-line, cad-sk-dim, cad-guide-drafting-aids, cad-dw-dim, cad-takeoff-duct, cad-building-wall, pdf-line, pdf-m-length]
order: 25
---
# Level and plumb while you draw

When you draw a line by clicking its points, the programs show you the moment it is level, plumb or square. It works the same in DESIGN, DRAWING, TAKEOFF, BUILDING and AlmostPDF.

## What you see
- **Red**: the line is level. The line turns red, and a red dashed line runs on past the pointer to the edge of what you see.
- **Green**: the line is plumb. The same, in green.
- **A small symbol beside the line**: Horizontal or Vertical. Where the tool knows the line before (DESIGN's Line, TAKEOFF's Duct and Add Branch, Duct on a shop drawing's sheet, and BUILDING's Wall from the second wall on), a square corner shows the Perpendicular symbol in the corner, and in DESIGN a line parallel to the one before shows the Parallel symbol.
- **The length and the angle**: where the tool shows them, the length sits on a dimension drawn beside the line and the angle on an arc from level to the line. The angle reads 0 to 180, on the side your pointer is on.

Red and green are the colors of the X and Y axes. None of this is saved or printed: it goes away when you click, press {{key:Esc}} or move off.

## How a line gets there
Bring the pointer close to level or plumb and the line is pulled onto it: within about 10 pixels, and never more than 12 degrees off. A point it catches first, such as an end, a middle, a duct or a wall, decides where the point goes; the colors then show only if that point happens to be level or plumb.

DRAWING's drafting keeps its own pull of 2 degrees, and ORTHO, POLAR, tracking and {{key:Shift}} still work as before. TAKEOFF's Duct keeps its 15 degree steps. BUILDING and AlmostPDF only had {{key:Shift}} before: now they pull onto level and plumb by themselves too, and {{key:Alt}} turns the pull off for that point.

## Where you see it
| Where | Tools |
| --- | --- |
| DESIGN sketches | [Line](help:cad-sk-line), 3-Point Rectangle's first edge, Center to Center Slot's first leg, the first leg of 3-Point Arc and Center Point Arc. [Sketch Dimension](help:cad-sk-dim) shows the dimension before you click: red while it will be horizontal, green while vertical. |
| DRAWING | The DRAFT line tools ([Snaps, ORTHO, POLAR and the grid](help:cad-guide-drafting-aids)), [Dimension](help:cad-dw-dim) (red or green while placing, black when placed), Section View's cut line and Measure. |
| TAKEOFF | [Duct](help:cad-takeoff-duct), Add Branch and Mark Rated Wall, and Duct on a shop drawing's sheet. |
| BUILDING | [Wall](help:cad-building-wall), Grid Line and Stair. |
| AlmostPDF | [Line](help:pdf-line), Arrow, Polyline, Arc, Callout, Dimension, and the [Length](help:pdf-m-length), Polylength, Area and Calibrate measures, level and plumb as the page is shown. |

## Typing an angle
In DESIGN's and BUILDING's **Angle** box, a number from 0 to 180 goes on the side your pointer is on. A negative number, or one over 180, goes exactly as typed, counter-clockwise from level, whatever side your pointer is on: -45 always goes 45 degrees below level. Typed lengths with an angle, like 3'<45 in DRAWING and 10'<45 in TAKEOFF, work as before.

## Colors that changed
So that green always means plumb: DRAWING's POLAR and tracking guide lines are gray, the line you see when a duct or wall catches the sheet's drawn lines in TAKEOFF and BUILDING is orange, and AlmostPDF's snap marker is violet.

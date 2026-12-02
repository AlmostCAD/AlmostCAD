---
program: jdpdf
area: MEASURE
kind: command
commands: [snap]
keywords: [osnap, object snap, endpoint snap, magnet]
related: [pdf-m-length, pdf-line, pdf-prefs]
order: 64
---
# Snap to Drawing

Turns snapping on or off. When it is on, your points jump to the ends and lines of the drawing itself.

## How to use it
1. Click **Snap** in the SCALE group on the MEASURE tab. A message says "Snap to drawing on" or "off". The button looks pressed while it is on.
2. Draw or measure. A marker shows where the point will land.
3. Hold {{key:Alt}} while you pick to turn snapping off for that one pick.

## Tips
- The snap marker is violet, so it is not mistaken for the green plumb guide. A snap that makes the line level or plumb shows the guide too.
- It snaps to the line work in the PDF, such as duct runs, grid lines and dimension ticks. Line ends win over points along a line.
- It works on drawings made of lines (CAD printed to PDF). A scan is a picture, so it has no lines to snap to.
- It applies to the line, polyline, rectangle, ellipse, polygon, cloud, callout, dimension, symbol and measuring tools, and Calibrate.
- The same switch is in [Preferences](cmd:prefs).

## Where it is
{{ui:MEASURE › SCALE}}
On the ribbon the button is labeled **Snap**.

{{show:snap}}

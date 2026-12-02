---
program: jdpdf
area: MARKUP
kind: command
commands: [line]
keywords: [straight line, draw line]
related: [pdf-arrow, pdf-polyline, pdf-m-length]
order: 31
---
# Line

Draws a straight line between two points.

## How to use it
1. Press {{key:L}}.
2. Drag from one end to the other. Or click the first point, then click the second.
3. Bring the line close to level or plumb and it turns red (level) or green (plumb), a dashed line of that color runs on to the edge of the page in sight, and a Horizontal or Vertical symbol shows beside it. Click and it is exact. Hold {{key:Shift}} to lock 45-degree steps (the guide shows at 0, 90, 180 and 270). Hold {{key:Alt}} to turn snapping and the pull to level or plumb off for the pick.

## Tips
- The red or green shows on screen only. The saved markup keeps its own color.
- With **Snap to Drawing** on, the line end jumps to the drawing's line ends and lines. See [Snap to Drawing](cmd:snap).
- New lines are red, 1.5 pt. In Properties you can change the width, dashed or dotted style, and put arrowheads on the **Start** or **End**.
- A line does not measure. To measure, use [Length](cmd:m-length).
- Double-click the tool button to keep it on for many markups; it stays on until you press {{key:Esc}} or pick another tool.

## Where it is
{{ui:MARKUP › SHAPES}} · key {{key:L}}

{{show:line}}

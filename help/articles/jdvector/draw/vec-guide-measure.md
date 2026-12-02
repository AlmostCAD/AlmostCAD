---
id: vec-guide-measure
title: Measure
program: jdvector
area: Tools
kind: guide
commands: [tool.measure]
keywords: [measure, distance, angle, dimension, tape, check size, info panel, copy a number]
related: [vec-guide-guides, vec-guide-properties, vec-guide-eyedropper-hand-zoom]
order: 14
summary: Read the distance and angle between two points. Nothing is added to the drawing.
---
# Measure

The Measure tool tells you how far apart two points are. It adds nothing to the drawing and makes no undo step.

## How to use it
1. Pick **Measure**. It shares a button with the Eyedropper. Click the triangle on the button to pick it. It has no key.
2. Press on the first point, drag to the second and let go. A small label at the end shows the distance and the angle.
3. The numbers are in the **INFO** panel: the distance (D), the angle, and the horizontal and vertical difference. Click a number to copy it.

Both ends snap to points like every tool: anchor points, centers, corners, midpoints, crossings and the grid. So a measurement from one corner to another is exact.

- Hold {{key:Shift}} to measure in 45° steps.
- Press {{key:Esc}} to clear the line. Picking another tool clears it too. Otherwise the last measurement stays until you start a new one.
- A click without a drag clears the line.

The numbers use the units you chose in {{ui:Edit › Preferences…}}.

Status bar: "Drag from point to point to measure (Shift in 45° steps); the numbers are in INFO".

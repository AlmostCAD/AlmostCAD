---
id: vec-guide-path-tools
title: Line Segment, Pencil and Scissors
program: jdvector
area: Tools
kind: guide
commands: [tool.line, tool.pencil, tool.scissors]
keywords: [line, line segment, pencil, freehand, scissors, cut path, split, backslash, length, angle]
related: [vec-guide-pen, vec-guide-shapes, vec-guide-guides]
order: 11
summary: Draw a straight line to a length and angle, sketch freehand with the Pencil and cut a path with the Scissors.
---
# Line Segment, Pencil and Scissors

## Line Segment (press {{key:\}})
Drag from the start to the end. Hold {{key:Alt}} to draw through the middle (the start becomes the center) and {{key:Shift}} for 45° steps. {{key:Space}} moves the line while you drag.

To type it, click without dragging. A box headed **LINE SEGMENT** asks for the **Length** and the **Angle** (in degrees, counter-clockwise from the right). Click **OK**.

Status bar: "Drag from start to end (Alt through the middle, Shift in 45° steps), or click to type it".

## Pencil ({{key:N}})
Drag to draw a freehand line. The Pencil fits curves and straight runs to your stroke. Hold {{key:Alt}} to close the line. A line that ends close to where it began closes by itself once it is long enough.

The options bar has **Fidelity**, in screen pixels. A low number follows the pointer closely. A high one gives a smoother line with fewer points. The default is 2.

## Scissors ({{key:C}})
Click on the outline of a path to cut it there. Near a point it cuts at the point.

> Tip: For a part that has to be exact, use the Line Segment and the shape tools with typed sizes. The Pencil is for sketches.

---
id: vec-guide-pen
title: Pen and the point tools
program: jdvector
area: Tools
kind: guide
commands: [tool.pen, tool.add-anchor, tool.delete-anchor, tool.anchor-point]
keywords: [pen, path, anchor point, handle, curve, corner, smooth, add point, delete point, convert point, bezier]
related: [vec-guide-selection, vec-guide-path-tools, vec-guide-guides]
order: 10
summary: Draw paths with the Pen, and add, delete or convert points with the Add, Delete and Anchor Point tools.
---
# Pen and the point tools

## Pen ({{key:P}})
The Pen draws a path point by point.
- **Click** for a corner point. **Drag** from the point for a curve: the line you pull out is the handle.
- To close the path, click the first point. To carry on from the end of a selected path, click its end point.
- Press {{key:Enter}} or double-click the last point to end the path. {{key:Ctrl}}+click on empty canvas ends it too.
- {{key:Backspace}} takes the last point back.
- Hold {{key:Shift}} to draw in 45° steps.
- Hold {{key:Alt}} over a point or handle and the Pen works as the Anchor Point tool. While you drag, {{key:Alt}} breaks the handle so the two sides move on their own.
- Hold {{key:Ctrl}} to grab points and handles (the Pen turns into Direct Selection for the moment).
- Hold {{key:Space}} while placing a point to move it.

The status bar says what a click will do: "Click to close the path, drag to shape the closing curve", "Click to add a point on this segment", "Click to delete this point" and so on.

Status bar when you start: "Click to start a path, drag for a curve (Alt converts a point, Ctrl grabs points)".

## Add Anchor Point (press {{key:+}})
Click a line or curve to add a point. The shape does not change. {{key:Alt}}+click deletes a point instead. It works on any path, selected or not.

## Delete Anchor Point (press {{key:-}})
Click a point to delete it. The path closes over the gap. {{key:Alt}}+click adds a point instead. The {{key:Delete}} key is different: it leaves a gap.

## Anchor Point ({{key:Shift+C}})
- Click a smooth point to make it a corner.
- Drag from a point to make it smooth.
- Drag a handle to move it alone.

## Where they are
All four are in one button on the tool strip, the one that shows the Pen. Click the small triangle to pick another.

> Tip: Draw with as few points as you can. A curve with two points and good handles cuts smoother than one with ten.

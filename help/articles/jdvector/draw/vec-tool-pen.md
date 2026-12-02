---
program: jdvector
area: Tools
kind: command
commands: [tool.pen]
keywords: [pen, path, curve, bezier, draw outline]
related: [vec-guide-pen, vec-tool-add-anchor, vec-tool-anchor-point]
order: 30
---
# Pen

Draws a path one point at a time, with straight or curved segments.

## How to use it
1. Press {{key:P}}.
2. Click for a corner point. Drag from the point for a curve: the line you pull out is the handle.
3. To close the path, click the first point. To end it open, press {{key:Enter}}, double-click the last point, or {{key:Ctrl}}+click empty canvas.

## Tips
- Click the end of a selected path to carry on from it. {{key:Backspace}} takes the last point back.
- {{key:Shift}} draws in 45° steps. {{key:Alt}} over a point makes the Pen work as Anchor Point. {{key:Ctrl}} grabs points.
- The status bar says what the next click will do.

## Where it is
{{ui:Tool strip}} (shares a button with the point tools) · key {{key:P}}

{{show:tool.pen}}

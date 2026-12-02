---
program: jdvector
area: Object menu
kind: command
commands: [pathfinder.crop]
keywords: [crop, cut to shape, cookie cutter]
related: [vec-guide-pathfinder, vec-object-front]
order: 670
---
# Crop

Uses the top shape as a cutter: every other shape is cut to its outline.

## How to use it
1. Select two or more shapes.
2. Pick {{ui:Object › Pathfinder › Crop}}, or click Crop in the PATHFINDER panel.

## Tips
- The top shape itself goes. Strokes go from shapes that have a fill.
- If the top shape does not overlap anything: "The top shape does not overlap anything".
- It is grayed out until two or more shapes are selected. A group counts as the shapes inside it.
- Arcs stay arcs. One undo step.

## Where it is
{{ui:Object › Pathfinder › Crop}}

{{show:pathfinder.crop}}

---
program: jdvector
area: Object menu
kind: command
commands: [pathfinder.trim]
keywords: [trim, hidden part, cut away]
related: [vec-guide-pathfinder, vec-object-front]
order: 650
---
# Trim

Cuts away the part of each shape that a shape in front hides.

## How to use it
1. Select two or more shapes.
2. Pick {{ui:Object › Pathfinder › Trim}}, or click Trim in the PATHFINDER panel.

## Tips
- Fills stay. Strokes go from shapes that have a fill.
- The pieces are separate paths. A shape that is hidden completely goes.
- It is grayed out until two or more shapes are selected. A group counts as the shapes inside it.
- Arcs stay arcs. One undo step.

## Where it is
{{ui:Object › Pathfinder › Trim}}

{{show:pathfinder.trim}}

---
program: jdvector
area: Object menu
kind: command
commands: [pathfinder.merge]
keywords: [merge, trim and join, same fill]
related: [vec-guide-pathfinder, vec-object-front]
order: 660
---
# Merge

Works like Trim, and touching pieces with the same fill become one.

## How to use it
1. Select two or more shapes.
2. Pick {{ui:Object › Pathfinder › Merge}}, or click Merge in the PATHFINDER panel.

## Tips
- Strokes go from shapes that have a fill, as in Trim.
- The pieces are separate paths.
- It is grayed out until two or more shapes are selected. A group counts as the shapes inside it.
- Arcs stay arcs. One undo step.

## Where it is
{{ui:Object › Pathfinder › Merge}}

{{show:pathfinder.merge}}

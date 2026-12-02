---
program: jdvector
area: Object menu
kind: command
commands: [pathfinder.exclude]
keywords: [exclude, xor, overlap cut out]
related: [vec-guide-pathfinder, vec-object-front]
order: 630
---
# Exclude

Keeps what only one shape covers and cuts out the parts where shapes overlap.

## How to use it
1. Select two or more shapes.
2. Pick {{ui:Object › Pathfinder › Exclude}}, or click Exclude in the PATHFINDER panel.

## Tips
- With more than two shapes, a spot stays when an odd number of them cover it.
- The result looks like the topmost shape.
- It is grayed out until two or more shapes are selected. A group counts as the shapes inside it.
- Arcs stay arcs. One undo step.

## Where it is
{{ui:Object › Pathfinder › Exclude}}

{{show:pathfinder.exclude}}

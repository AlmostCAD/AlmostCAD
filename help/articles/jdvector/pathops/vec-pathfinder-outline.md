---
program: jdvector
area: Object menu
kind: command
commands: [pathfinder.outline]
keywords: [outline, edges, lines only]
related: [vec-guide-pathfinder, vec-object-front]
order: 680
---
# Outline

Turns the shapes into lines: their edges, cut into pieces where the outlines cross each other.

## How to use it
1. Select two or more shapes.
2. Pick {{ui:Object › Pathfinder › Outline}}, or click Outline in the PATHFINDER panel.

## Tips
- The lines come out grouped, with no fill. Each line is a hairline in the color of its shape's fill, or of its stroke if it has no fill.
- It is grayed out until two or more shapes are selected. A group counts as the shapes inside it.
- Arcs stay arcs. One undo step.

## Where it is
{{ui:Object › Pathfinder › Outline}}

{{show:pathfinder.outline}}

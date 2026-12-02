---
program: jdvector
area: Tools
kind: command
commands: [tool.shapebuilder]
keywords: [shape builder, merge regions, split shape, subtract, overlap]
related: [vec-guide-shape-builder, vec-guide-pathfinder]
order: 115
---
# Shape Builder

Cuts overlapping shapes into regions so you can keep, merge or delete them.

## How to use it
1. Select two or more overlapping shapes. With fewer the status bar asks you to.
2. Press {{key:Shift+M}}.
3. Click a region to make it a shape of its own. Drag across regions to merge them. {{key:Alt}} and click or drag deletes regions. {{key:Shift}} and drag a box takes everything it touches.

## Tips
- The new shape looks like the one where you started. {{key:Esc}} drops a drag. Arcs stay arcs.
- Double-click the tool's button for the **SHAPE BUILDER TOOL OPTIONS** window: **Consider open filled paths as closed** and **Show the drag path**.

## Where it is
{{ui:Tool strip}} · key {{key:Shift+M}}

{{show:tool.shapebuilder}}

---
id: vec-guide-shape-builder
title: Shape Builder
program: jdvector
area: Tools
kind: guide
commands: [tool.shapebuilder]
keywords: [shape builder, merge regions, split shape, delete region, combine, subtract, overlapping shapes, tool options]
related: [vec-guide-pathfinder, vec-guide-selection]
order: 31
summary: Build a new shape out of overlapping shapes by dragging across the regions you want to keep or merge.
---
# Shape Builder ({{key:Shift+M}})

The Shape Builder cuts overlapping shapes into regions and lets you click or drag across them to keep, merge or delete. Use it when Pathfinder's ten buttons are too blunt.

## How to use it
1. Select two or more overlapping shapes. With fewer than two the status bar says "Select two or more overlapping shapes first, then use this tool on them".
2. Pick **Shape Builder**.
3. **Click** a region to make it a shape of its own.
4. **Drag across** regions to merge them into one shape. The new shape looks like the one where you started.
5. Hold {{key:Alt}} and click or drag across regions to **delete** them.
6. Hold {{key:Shift}} and drag a box to take everything the box touches.
7. {{key:Esc}} drops a drag.

Status bar: "Drag across regions to merge, click one to split it out, Alt to delete, Shift+drag a box".

## Options
Double-click the tool's button. The **SHAPE BUILDER TOOL OPTIONS** window has two boxes:
- **Consider open filled paths as closed:** a path that is not closed counts as a shape, its ends joined by a straight line, like its fill. When this is off such paths are left alone.
- **Show the drag path:** draws a line along the path of the pointer while you drag across regions.

The tool has its own button on the strip. Arcs stay arcs.

---
id: vec-guide-pathfinder
title: Pathfinder
program: jdvector
area: Panels
kind: guide
commands: [pathfinder.unite, pathfinder.minusFront, pathfinder.intersect, pathfinder.exclude, pathfinder.divide, pathfinder.trim, pathfinder.merge, pathfinder.crop, pathfinder.outline, pathfinder.minusBack, window.panel.pathfinder]
keywords: [pathfinder, unite, union, minus front, subtract, cut out, intersect, exclude, divide, trim, merge, crop, outline, minus back, combine shapes, boolean, hole]
related: [vec-guide-shape-builder, vec-guide-arrange, vec-guide-group, vec-guide-dxf]
order: 30
summary: The ten ways to combine or cut shapes, in the panel and in the Object menu.
---
# Pathfinder

Pathfinder combines or cuts the selected shapes. Select two or more, then click a button in the **PATHFINDER** panel or pick the same name from {{ui:Object › Pathfinder}}. Each is one undo step. The buttons are grayed out until two or more shapes are selected. Arcs stay arcs.

## Shape Modes
The shapes become one.

| Mode | What you get |
| --- | --- |
| [Unite](cmd:pathfinder.unite) | All the shapes become one outline. |
| [Minus Front](cmd:pathfinder.minusFront) | The shapes in front are cut out of the one at the back. |
| [Intersect](cmd:pathfinder.intersect) | Only the part where the shapes overlap is kept. |
| [Exclude](cmd:pathfinder.exclude) | The parts where the shapes overlap are cut out. |

## Pathfinders
The shapes are cut apart or cut to each other.

| Mode | What you get |
| --- | --- |
| [Divide](cmd:pathfinder.divide) | The shapes are cut apart along their outlines into pieces. |
| [Trim](cmd:pathfinder.trim) | What a front shape hides is cut away. Fills stay, strokes go. |
| [Merge](cmd:pathfinder.merge) | Like Trim, and touching pieces of one fill become one. |
| [Crop](cmd:pathfinder.crop) | The top shape cuts all the others to its own outline. |
| [Outline](cmd:pathfinder.outline) | All the edges become lines in the colors of the fills. |
| [Minus Back](cmd:pathfinder.minusBack) | The shapes behind are cut out of the one in front. |

Point at a button and the note under the buttons says what it does.

## Cut a hole in a plate
1. Draw the plate and a circle over it.
2. Select both.
3. Make sure the circle is in front. Use {{ui:Object › Arrange › Bring to Front}} on it if it is not.
4. Click **Minus Front**.

The plate has a hole. In the DXF the hole is one CIRCLE.

## When it will not work
- "The shapes do not overlap" appears for Intersect when nothing overlaps.
- "Nothing would be left" appears when the cut removes everything.
- "These shapes cannot be combined reliably: some of their edges almost touch. Move one of them a little and try again" appears when two edges almost touch.

> Tip: Which shape is in front decides the result. See [Arrange, lock and hide](help:vec-guide-arrange).

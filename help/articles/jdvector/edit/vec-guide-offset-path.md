---
id: vec-guide-offset-path
title: Offset Path
program: jdvector
area: Object menu
kind: command
commands: [path.offset]
keywords: [offset, grow, shrink, kerf, inset, outset, parallel outline, margin, border, round corners, miter]
related: [vec-guide-outline-stroke, vec-guide-pathfinder, vec-guide-dxf]
order: 27
summary: Make a new outline a set distance outside or inside a path. Circles stay true arcs.
---
# Offset Path

Makes a new outline a set distance from the selected paths.

## How to use it
1. Select one or more paths.
2. Pick **Offset Path…** from {{ui:Object › Path}}.
3. Type the **Offset**. A positive distance grows the shape. A negative one shrinks it. The window starts on 1/8".
4. Pick the **Joins**: **Round** (the default), **Miter** or **Bevel**. For Miter, set the **Miter limit**, how far a sharp corner may stick out before it is cut off (default 4).
5. Click **OK**. It is one undo step.

**Preview** shows the new outline on the drawing while the window is open. On a shape with many segments (over 300) the preview waits until you stop typing. Over 3,000 segments there is no preview, and OK still does the offset.

If nothing would be left, or the distance is zero, the window says why and stays open.

Circles and rounded corners stay made of true arcs.

> Tip: Select nothing and the command says "Select the paths to offset first".

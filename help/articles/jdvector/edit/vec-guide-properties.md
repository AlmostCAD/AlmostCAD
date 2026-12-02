---
id: vec-guide-properties
title: Properties and INFO panels
program: jdvector
area: Panels
kind: guide
commands: [window.panel.properties, window.panel.info, window.panel.align, window.panel.pathfinder, window.panel.layers]
keywords: [properties, info, panel, fill, stroke, weight, cap, join, dash, opacity, color, line weight, window menu]
related: [vec-guide-transform, vec-guide-layers, vec-guide-align, vec-guide-pathfinder]
order: 23
summary: What each panel shows: the look of what is selected, live numbers, and how to show or hide them.
---
# Properties and INFO panels

The panels are down the right side. The Window menu has a checked entry for each one. Click a panel's title to fold it.

## PROPERTIES
Shows the selected objects in sections you can fold:
- **Transform:** reference point, X, Y, W, H, Rotate. See [Move, size and turn with numbers](help:vec-guide-transform).
- **Shape:** the settings of a live shape: the corner radius of a rectangle, the width and height of an ellipse, the sides and radius of a polygon, the points and radii of a star.
- **Appearance:** **Fill** and **Stroke** (click the swatch to pick a color), **Weight** in points, **Cap** (Flat End, Round End, Square End), **Join** (Miter Corner, Round Corner, Bevel Corner) and **Dash** (Solid, Dashed, Dotted, Dash dot, Long dash). When selected objects differ it says **Mixed**.
- **Opacity:** a slider and a percentage.

Which sections are folded is remembered.

## INFO
Read-only numbers. It is docked above Layers so it stays in view. Click a number to copy it.
- Nothing selected: X and Y of the pointer.
- Something selected: X, Y, W and H of the selection.
- While you drag: the live numbers of the tool: dX, dY, D and Angle while moving, W, H and Scale while scaling, Angle while turning, the size of a shape as you draw it.

## ALIGN, PATHFINDER and LAYERS
See [Align and distribute](help:vec-guide-align), [Pathfinder](help:vec-guide-pathfinder) and [Layers](help:vec-guide-layers).

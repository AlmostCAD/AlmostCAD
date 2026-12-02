---
id: vec-guide-selection
title: Selecting: Selection, Direct Selection, Group Selection and Lasso
program: jdvector
area: Tools
kind: guide
commands: [tool.select, tool.direct, tool.group-select, tool.lasso, select.all, select.none, select.inverse, select.reselect, select.sameFill, select.sameStroke, select.sameWeight, select.sameFillStroke, select.above, select.below]
keywords: [select, selection, direct selection, group selection, lasso, marquee, select behind, pick behind, select all, deselect, inverse, same color, nudge, arrow keys, grab points, box select]
related: [vec-guide-group, vec-guide-layers, vec-guide-transform, vec-guide-pen]
order: 20
summary: Pick whole objects, single points or whole groups, select what is behind, and use the Select menu.
---
# Selecting

## Selection ({{key:V}})
Works on whole objects.
- **Click** to select, **drag** to move. {{key:Shift}} adds to the selection. {{key:Alt}} while dragging makes a copy. {{key:Ctrl}} grabs points (it works as Direct Selection for the moment).
- **Drag on empty canvas** to draw a box that selects what it touches.
- **Drag a corner** of the selection box to scale. {{key:Shift}} keeps the shape, {{key:Alt}} works from the middle. Drag just outside a corner to turn.
- **Alt+click** picks what is behind the top object. Click again (Alt or Ctrl+Alt) for the next one down.
- **Double-click a group** to work inside it. See [Groups and isolation](help:vec-guide-group).
- **Arrow keys** nudge the selection. {{key:Shift}} with an arrow moves ten times as far. The nudge is 1/16" until you change it in Preferences.
- {{key:Enter}} with something selected opens the Move window.

Status bar: "Click to select, drag to move (Shift to add, Alt to copy, Ctrl to grab points)".

## Direct Selection ({{key:A}})
Works on points and segments.
- Click an anchor point or a segment to select it, and drag to move it. {{key:Shift}} adds. {{key:Alt}} breaks a handle.
- Drag a box to select several points.
- {{key:Alt}}+click selects a whole path. {{key:Alt}}+drag moves a copy.
- {{key:Delete}} with points selected removes the points and the segments touching them, which leaves a **gap**. A segment selected alone deletes just that segment and its two points stay as ends. To close up over a point instead, use the Delete Anchor Point tool. See [Pen and the point tools](help:vec-guide-pen).

## Group Selection
Click an object inside a group. Click again to add the group around it, and again for the next group out, up to the outermost. {{key:Shift}} adds, {{key:Alt}} grabs points, {{key:Ctrl+Alt}}+click picks what is behind. It has no key. It shares a button with Direct Selection.

## Lasso ({{key:Q}})
Drag a loop around points to select them. The loop closes itself. It picks the points inside it, and the segments it crosses on a path that has none inside. {{key:Shift}} adds, {{key:Alt}} takes away. Click empty canvas to deselect.

## The Select menu
| Command | Key |
| --- | --- |
| [Select All](cmd:select.all) | {{key:Ctrl+A}} |
| [Deselect](cmd:select.none) | {{key:Ctrl+Shift+A}} |
| [Inverse](cmd:select.inverse) | |
| [Reselect](cmd:select.reselect) (the last choice again, on the drawing as it is now) | {{key:Ctrl+6}} |
| Same > [Fill Color](cmd:select.sameFill), [Stroke Color](cmd:select.sameStroke), [Stroke Weight](cmd:select.sameWeight), [Fill and Stroke](cmd:select.sameFillStroke) | |
| [Next Object Above](cmd:select.above) | {{key:Ctrl+Alt+]}} |
| [Next Object Below](cmd:select.below) | {{key:Ctrl+Alt+[}} |

These pick only what can be picked: objects on a visible, unlocked layer that are not hidden or locked. Inside an isolated group they pick inside that group. Selecting is not a change to the drawing, so none of it is an undo step.

## Where they are
Selection is the top button of the tool strip. Direct Selection, Group Selection and Lasso share the next one.

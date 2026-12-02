---
id: vec-guide-group
title: Groups, isolation and compound paths
program: jdvector
area: Object menu
kind: guide
commands: [object.group, object.ungroup, object.isolate, object.exitIsolation, path.makeCompound, path.releaseCompound, path.fillNonzero, path.fillEvenodd, object.expandShape, object.expand, path.join, path.close, path.reverse]
keywords: [group, ungroup, isolation, isolate, compound path, hole, make, release, fill rule, even odd, expand shape, join, close, reverse direction]
related: [vec-guide-selection, vec-guide-layers, vec-guide-pathfinder, vec-guide-outline-stroke]
order: 25
summary: Tie objects together as a group, work on one group alone, and make a path with holes.
---
# Groups, isolation and compound paths

## Group and Ungroup
- [Group](cmd:object.group) ({{key:Ctrl+G}}) ties the selected objects together so they select and move as one.
- [Ungroup](cmd:object.ungroup) ({{key:Ctrl+Shift+G}}) releases a selected group. It is grayed out when no group is selected.

## Isolation
Isolation lets you work inside one group alone.
- **Enter:** double-click a group with the Selection tool, or select it and pick [Isolate Selected Group](cmd:object.isolate) in the Object menu. A double-click on a group inside an isolated group goes one level deeper.
- While isolated, the rest of the drawing is faded to 20% and cannot be picked. What you draw goes into the group. A bar at the top of the drawing shows the path, like "Layer 1 > Group", and an **Exit Isolation** button.
- **Leave** one level: press {{key:Esc}}, double-click empty canvas, click **Exit Isolation**, or use [Exit Isolation](cmd:object.exitIsolation) in the Object menu.
- New, Open, and an Undo or Delete that removes the group also leave isolation.

## Compound paths
A compound path is several outlines treated as one object, so the inner ones become holes.
- [Make](cmd:path.makeCompound) ({{key:Ctrl+8}}) in {{ui:Object › Compound Path}}: select at least two paths. They take the look of the one at the back and use the even-odd rule, so an outline inside another is a hole.
- [Release](cmd:path.releaseCompound) ({{key:Ctrl+Alt+Shift+8}}) breaks it back into paths.
- **Non-Zero Fill Rule** and **Even-Odd Fill Rule** in the same submenu choose how overlapping parts of one compound path are filled.
- A group cannot be made compound: ungroup it first.

> Tip: For a part with a hole, you can also use Pathfinder's Minus Front. See [Pathfinder](help:vec-guide-pathfinder).

## Path commands
{{ui:Object › Path}} has:
- [Join](cmd:path.join) ({{key:Ctrl+J}}): joins open paths or selected end points.
- [Close](cmd:path.close): closes a selected open path.
- [Reverse Path Direction](cmd:path.reverse).
- **Average…** ({{key:Ctrl+Alt+J}}) moves two or more selected points to their average place: Horizontal (one height), Vertical (one above the other) or Both (one spot). **Join and Average** ({{key:Ctrl+Alt+Shift+J}}) does both.
- [Offset Path…](help:vec-guide-offset-path) and [Outline Stroke](help:vec-guide-outline-stroke).

[Expand Shape](cmd:object.expandShape) turns a live shape (a rectangle, ellipse, polygon or star) into a plain path. **Expand…** asks what to expand: **Object** and **Stroke**.

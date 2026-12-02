---
id: vec-guide-guides
title: Guides, rulers, the ruler origin and snapping
program: jdvector
area: View
kind: guide
commands: [view.rulers, view.grid, view.guidesShow, view.guidesLock, view.guidesMake, view.guidesClear, view.snapping, view.smartGuides, view.snapPoint, view.snapGrid]
keywords: [guide, ruler, origin, zero point, 0 0, snap, snapping, grid, smart guides, F3, snap to point, snap distance]
related: [vec-guide-dxf, vec-prefs, vec-guide-navigation]
order: 16
summary: Pull guides off the rulers, move the zero point, and control what snaps to what.
---
# Guides, rulers, the ruler origin and snapping

## Rulers
Show or hide the rulers with {{key:Ctrl+R}} ([Rulers](cmd:view.rulers) in the View menu). They count from the bottom-left corner of the artboard, with Y up. In {{ui:Edit › Preferences…}} you can set **Coordinates** to count from the top-left with Y down instead. Right-click a ruler to change its units: Fractions of an inch, Decimal inches, Millimeters or Points.

## Guides
- **Make one:** drag from a ruler onto the drawing. {{key:Shift}} snaps it to the ruler's ticks.
- **Move one:** drag it with the Selection or Direct Selection tool. Objects win over guides when both are under the pointer.
- **Remove one:** drag it back onto the ruler, or select it and press {{key:Delete}}.
- **Make guides from objects:** select them and use [Make Guides](cmd:view.guidesMake) ({{key:Ctrl+5}}) in {{ui:View › Guides}}.
- **Hide, lock, clear:** {{ui:View › Guides}} has Hide Guides ({{key:Ctrl+;}}), Lock Guides ({{key:Ctrl+Alt+;}}) and [Clear Guides](cmd:view.guidesClear).

Guides are saved in the .jdv file and drawn in green. They are never exported to SVG, DXF, PDF or PNG.

## The ruler origin
Drag from the square where the two rulers meet onto the drawing to set the 0, 0 point for the rulers and for the X and Y fields. Double-click the square to put it back.

> Warning: The ruler origin is only for reading and typing positions. **Exports still count from the artboard's bottom-left corner**, whatever the rulers say. A DXF's 0, 0 is the artboard corner.

## Grid
{{ui:View › Grid}} ({{key:Ctrl+'}}) shows it. Set **Grid size** and **Subdivisions** in Preferences (the default is 1" with 8 subdivisions).

## Snapping
- **Snapping** ({{key:F3}}) is the master switch. Off, nothing pulls at all, even in the middle of a drag. A toast says "Snapping on" or "Snapping off".
- **Smart Guides** ({{key:Ctrl+U}}) draw a thin horizontal or vertical line through a point you are lining up with, and pull to it.
- **Snap to Point** pulls to anchor points, the centers, corners and edge midpoints of objects and artboards, places where two paths cross, and visible guides.
- **Snap to Grid** ({{key:Ctrl+Shift+'}}) pulls to the grid.
- The three switches keep their own state when you turn Snapping off and on.
- {{key:Ctrl}} does **not** turn snapping off. {{key:F3}} does.
- The snap distance is in Preferences: **Snap distance (pixels)**. It is also how close you must be to pick a line or a point by clicking. The default is 6.

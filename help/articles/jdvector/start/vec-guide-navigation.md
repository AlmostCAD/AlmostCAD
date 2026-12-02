---
id: vec-guide-navigation
title: Zoom and move around the drawing
program: jdvector
area: View
kind: guide
commands: [view.zoomIn, view.zoomOut, view.fit, view.fitAll, view.zoomSelection, view.actual, tool.hand, tool.zoom]
keywords: [zoom, pan, scroll, wheel, middle button, touchpad, pinch, fit, F6, actual size, hand, navigation]
related: [vec-getting-started, vec-prefs, vec-keys, vec-guide-eyedropper-hand-zoom]
order: 2
summary: Zoom and pan with the wheel, the middle button, the Space bar or a touchpad, and switch what the wheel does.
---
# Zoom and move around the drawing

## With a mouse
| To do this | Do this |
| --- | --- |
| Zoom in or out | Roll the wheel. Forward zooms in, and it zooms toward the pointer. |
| Scroll sideways | Hold {{key:Shift}} and roll the wheel. |
| Scroll up and down | Hold {{key:Alt}} and roll the wheel. |
| Slide the drawing | Hold the middle button and drag, or hold {{key:Space}} and drag. |
| Fit the artboard | Press {{key:F6}} or {{key:Ctrl+0}}, or double-click the middle button. |
| Fit everything you drew | Press {{key:Ctrl+Alt+0}}. |
| Zoom to the selection | Press {{key:Ctrl+Alt+1}}. |
| Zoom to 100% | Press {{key:Ctrl+1}}. |

## With a touchpad
- A two-finger swipe scrolls the drawing.
- A pinch zooms.

## Make the wheel scroll instead
Open {{ui:Edit › Preferences…}}, go to **Navigation** and set **Mouse wheel** to **Scrolls**. Then the plain wheel scrolls up and down, {{key:Shift}} with the wheel scrolls sideways, and {{key:Ctrl}} with the wheel zooms. With **Zooms** (the default) the plain wheel zooms. A touchpad swipe always scrolls and a pinch always zooms, whatever this says.

## With any tool
- Hold {{key:Space}} and drag to slide the drawing without leaving your tool. While you are drawing a point or a shape, {{key:Space}} moves that point or shape instead.
- Hold {{key:Ctrl+Space}} and click, or drag a box, to zoom in. Hold {{key:Ctrl+Alt+Space}} and click to zoom out.
- Double-click the **Hand** tool to fit the artboard. Double-click the **Zoom** tool for 100%.

## The zoom box
The box in the status bar takes a typed percentage like 250 or 250%. Press {{key:Enter}} to apply it and {{key:Esc}} to put the old one back. Zoom runs from 3% to 6400%. The small arrow beside it lists the usual levels. {{key:Ctrl++}} and {{key:Ctrl+-}} step in and out.

> Tip: Lost the drawing? Press {{key:Ctrl+Alt+0}} to fit everything you drew, even what is off the artboard.

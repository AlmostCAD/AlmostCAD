---
id: vec-guide-transform-tools
title: Rotate, Reflect, Scale and Shear tools
program: jdvector
area: Tools
kind: guide
commands: [tool.rotate, tool.reflect, tool.scale, tool.shear]
keywords: [rotate, turn, reflect, mirror, flip, scale, resize, shear, slant, copy, center point, angle, percent]
related: [vec-guide-transform, vec-guide-shapes, vec-prefs]
order: 13
summary: Turn, mirror, resize or slant what is selected with a click and a drag, or type the numbers.
---
# Rotate, Reflect, Scale and Shear tools

These four tools work on what is selected. They all work the same way:
1. Select the objects.
2. Pick the tool.
3. **Click** to set the point it works about (the center of the turn, a point of the mirror line, the fixed point of the scale or shear). The point snaps to circle centers, polygon centers and anchor points.
4. **Drag** to do it. Let go to finish.

To type the numbers instead, {{key:Alt}}+click to set the point and open the window of that tool. You can also double-click the tool's button on the strip. Each window has **OK**, **Copy** (does it to a copy and leaves the original), **Cancel** and a **Preview** that shows the result on the drawing before you accept.

{{key:Ctrl+D}} (Transform Again) repeats the last turn, mirror, scale, shear or move, a copy too.

## Rotate ({{key:R}})
Drag to turn. {{key:Shift}} turns in 45° steps, {{key:Alt}} makes a copy. Window: **ROTATE**, with **Angle** in degrees (a positive angle turns counter-clockwise).

Status bar: "Click to set the center, drag to rotate (Shift for 45°, Alt to copy, Alt+click to type)".

## Reflect ({{key:O}})
Click a point of the mirror line, then drag to turn the line. It runs through the point and the pointer. {{key:Shift}} snaps it to 45° steps, {{key:Alt}} copies. Window: **REFLECT**, with **Horizontal axis** (top and bottom swap places), **Vertical axis** (left and right swap places) or **Angle** of the axis.

## Scale ({{key:S}})
Drag to scale about the point you clicked. {{key:Shift}} keeps the shape, {{key:Alt}} copies. Window: **SCALE**, with **Uniform** (one percentage, 100% is the size it is now) or **Non-uniform** (Horizontal and Vertical).
- **Scale strokes** and **Scale corners** are boxes in the window and in Preferences. Both are off by default, so a 1/16" part keeps its line weight and its corner radius when you scale it.

## Shear
Drag sideways for a horizontal shear, up or down for a vertical one. {{key:Shift}} keeps the axis horizontal or vertical, {{key:Alt}} copies. Window: **SHEAR**, with **Shear angle** and **Angle of the axis**. Shear has no key. Pick it from the strip.

## Where they are
Rotate and Reflect share one button on the strip. Scale and Shear share the next. Click the triangle on the button to pick the other.

> Tip: To turn a part exactly 90°, select it and use {{ui:Object › Transform › Rotate…}}. Type 90 and click OK.

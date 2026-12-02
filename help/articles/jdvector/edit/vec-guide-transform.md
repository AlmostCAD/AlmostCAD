---
id: vec-guide-transform
title: Move, size and turn with numbers
program: jdvector
area: Object menu
kind: guide
commands: [object.move, object.rotate, object.reflect, object.scale, object.shear, object.transformAgain, object.transformEach, window.panel.properties, window.panel.info]
keywords: [move, transform, transform again, transform each, properties, X Y W H, reference point, nudge, exact size, position, rotate by angle, copy]
related: [vec-guide-transform-tools, vec-guide-properties, vec-prefs, vec-guide-align]
order: 22
summary: Move, turn, mirror, scale or slant by typing numbers, repeat a transform, and set exact position and size in Properties.
---
# Move, size and turn with numbers

## Object > Transform
Select the objects, then open {{ui:Object › Transform}}:

| Command | What it does |
| --- | --- |
| [Move…](cmd:object.move) ({{key:Ctrl+Shift+M}} or {{key:Enter}}) | **MOVE** window: **Horizontal** and **Vertical** distance, or **Distance** and **Angle**. |
| [Rotate…](cmd:object.rotate) | **ROTATE**: **Angle** in degrees. |
| [Reflect…](cmd:object.reflect) | **REFLECT**: a horizontal axis, a vertical axis or an angle. |
| [Scale…](cmd:object.scale) | **SCALE**: Uniform or Non-uniform percentages. |
| [Shear…](cmd:object.shear) | **SHEAR**: **Shear angle** and **Angle of the axis**. |
| [Transform Again](cmd:object.transformAgain) ({{key:Ctrl+D}}) | Repeats the last transform. |
| [Transform Each…](cmd:object.transformEach) ({{key:Ctrl+Alt+Shift+D}}) | **TRANSFORM EACH**: scale, move and turn each object about its own point. |

Each window has a **Reference point** list (which point of the selection it works about), **OK**, **Copy** (does it to a copy) and **Cancel**, and a **Preview** box that shows the result on the drawing while the window is open. The result is one undo step named after what you chose.

To move by a set step, use the arrow keys. The step (**Nudge distance**) and the **Shift+arrow** multiplier are in [Preferences](help:vec-prefs). The defaults are 1/16" and 10 times.

## Exact position and size in Properties
Select an object and look at **Transform** in the **PROPERTIES** panel:
- **Reference point:** the nine-dot grid picks which point of the selection X, Y, W, H and Rotate work about. It starts on the center.
- **X** and **Y:** where that point is, counting from the artboard origin.
- **W** and **H:** the width and height. Typing one scales the selection.
- **Rotate:** turn the selection by that many degrees (counter-clockwise is positive).

Type sizes the shop way: 3-1/8, 2'-6", 25mm.

> Tip: To put a 1" hole at the middle of a 12 x 8 plate, select the circle, leave the Reference point on the center, and type X 6 and Y 4.

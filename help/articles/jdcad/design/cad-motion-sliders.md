---
program: jdcad
area: DESIGN
kind: command
commands: [motion.sliders]
keywords: [jog, slider panel, scrub, animate parameter, pin parameter, explode slider, move axis live, joint slider, turn joint]
related: [cad-motion-axis, cad-motion-explode, cad-motion-study, cad-guide-motion, cad-joint]
order: 153
---
# Sliders

Sliders shows or hides the Sliders panel. Use it to jog machine axes, drag pinned parameters, slide an exploded view apart and run a motion study. The model follows live.

## How to use it
1. Click **Sliders**. The panel opens. Click it again to close it.
2. Drag a slider or press a button. Each section of the panel is described below.

## The panel
| Section | What it holds |
| --- | --- |
| MACHINE AXES | One slider for each axis, with **Home** and **Center** buttons. Right-click an axis for **Go Home**, **Set Home Here** and **Edit Feature**. |
| JOINTS | One slider for each motion of each [Joint](cmd:joint): Rev1 for a revolute joint, Cylindrical1_Rotation and Cylindrical1_Slide for a cylindrical one. Right-click one for **Go to Rest**, **Set Rest Here** and **Edit Joint**. **Home** puts the joints at their rest too. |
| MOTION | A slider over the whole motion study, **Play** and **Pause**, and **Crash Check**. |
| PARAMETERS | **Pin Parameter** adds a slider for any parameter. Right-click a pinned parameter for **Slider Range...** to set its limits, or **Unpin** to remove it. |
| EXPLODE | **Amount**, **Together** and **Apart**, Right-click the Amount row for **Edit Exploded View**, **Trail Lines** and **Delete Exploded View**. |
| FOLD | **Folded** (0 % flat, 100 % as modeled) for the sheet metal parts, with **Flat** and **Folded** buttons. Right-click the row for [Fold Animation](cmd:motion.fold). |

## Tips
- Dragging a pinned parameter changes the model, so it is a quick way to try sizes.
- The first time you make an exploded view, the panel opens by itself.

## Where it is
{{ui:DESIGN › SOLID › MOTION}}

{{show:motion.sliders}}

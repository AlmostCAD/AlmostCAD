---
program: jdcad
area: DESIGN
kind: command
commands: [motion.axis]
keywords: [slide, linear axis, rotary axis, gantry, carriage, ram, joint, travel limits, jog, machine axis, home position]
related: [cad-motion-study, cad-motion-sliders, cad-motion-home, cad-guide-motion]
order: 150
---
# Machine Axis

Machine Axis makes bodies slide or turn as one axis of a machine, like a gantry, a carriage, a ram or a rotary table. It sets the travel limits and the home position.

## How to use it
1. Click **Machine Axis**.
2. Click the bodies that move in the **Moving Bodies** box.
3. Click the **Axis** they move along or turn about: an origin axis, a straight edge, a sketch line or a round face. It starts as the X axis.
4. Pick the **Type**: **Linear** or **Rotary**.
5. Type an **Axis Name**. A single letter works best: X, Y or Z for slides and A, B or C for rotaries. AlmostCAD fills in a free letter for you. The name is the name of the position value, so you can use it in expressions. It has to start with a letter and use only letters, digits and underscores.
6. Set **Position**, **Travel Min**, **Travel Max** and **Home**. Click **OK**.

## Options
| Option | What it does |
| --- | --- |
| Position | Where the axis sits now. Linear is in inches. Rotary shows as **Angle**, in degrees. |
| Travel Min, Travel Max | How far it can go each way. Linear starts at -12 in and 12 in. Rotary starts at -180 deg and 180 deg. |
| Home | The position the **Home** buttons return to. Starts at 0. |

## Tips
- Bodies of axes you add later that ride on this one move with it. Put them in its Moving Bodies, too.
- If Travel Max is not above Travel Min, AlmostCAD says "Travel Max: must be above Travel Min". A name that is not allowed, or is already used, is refused with a message.
- Jog the axis with the sliders. See [Sliders](cmd:motion.sliders).
- Or drag a part the axis moves right in the canvas: it goes only along its axis (a rotary part turns about it) and stops at the travel limits. It moves in steps of 1/16" or 1 degree; hold {{key:Shift}} to drag free. The whole drag is one undo step. If several axes move the part (a head on a carriage on a bridge), the drag moves the axis that moves the fewest parts, the part's own. An axis whose position is an expression of other values does not drag.
- To make axes move one after another, use [Motion Study](cmd:motion.study).

## Where it is
{{ui:DESIGN › SOLID › MOTION}}

{{show:motion.axis}}

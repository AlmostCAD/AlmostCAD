---
program: jdcad
area: DESIGN
kind: command
commands: [sk.underList]
keywords: [under constrained, not fully defined, degrees of freedom, what can move, blue lines]
related: [cad-sk-autoconstrain, cad-guide-sketching, cad-guide-sketch-curves-text]
order: 151
---
# Under-Constrained List

Under-Constrained List opens a panel that lists every curve and point in the sketch that can still move. The sketch's colors stay as they are: what is fixed shows black.

## How to use it
1. In a sketch, click **Under-Constrained List**. It is in the menu under **CONSTRAINTS** in the SKETCH tab. The UNDER-CONSTRAINED panel opens beside the SKETCH PALETTE.
2. Click a row to pick that curve or point in the sketch. Then dimension or constrain it.

The list follows the sketch: each constraint or dimension you add takes the rows it fixes off the list. When nothing can move, the panel says "Nothing can move: the sketch is fully constrained."

## The rows
- The first line says how many items can still move and how many degrees of freedom the sketch has.
- Each row names a curve or a point that sits on no curve, with **Free** (nothing holds it yet) or **Partly fixed** (it can still move some ways). Construction curves say so.

Click **Under-Constrained List** again, or the panel's close button, to close it. Drag its title bar to move it.

## Where it is
{{ui:DESIGN › SKETCH › CONSTRAINTS}} (open the menu under the group name)

{{show:sk.underList}}

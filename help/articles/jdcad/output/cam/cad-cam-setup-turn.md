---
program: jdcad
area: MANUFACTURE
kind: command
commands: [cam.setupTurn]
keywords: [lathe setup, turning, bar stock, chuck]
related: [cad-guide-cam-milling, cad-guide-cam-turning]
order: 21
---
# Turning Setup

A turning setup says what a program turns on the lathe: the lathe, the part on the spindle's axis, the bar it is turned from and the program's zero.

## How to use it
1. Click {{ui:MANUFACTURE > MILLING > SETUP > Turning Setup}}.
2. Pick the lathe, its post and the material.
3. Pick the **Spindle Axis**: the direction along the part from its back (the chuck) to its front. The part is turned round its box's middle.
4. Pick the **Origin**: the model's front face (the start), the stock's front face or the model's back face. Z 0 is there, on the axis.
5. Set the bar: **Bar Diameter** (blank: the model's largest diameter plus twice the **Radial Offset**, which is taken on the radius, 1/16" at the start), **Front Offset** (0.05": what Face takes off) and **Back Offset (Grip)** (1.5": the bar behind the part, which the chuck holds and the part off takes). The chuck's jaws hold as much of it as they are long (1 1/4" on the 10" chuck, 1" on the 8"), no more: the dialog's last line says how much they hold, and warns when they hold all of it (the part off and the passes that run past the part's back would run into them: give at least the jaws' length plus 1/4"). An operation whose tool reaches into the jaws says so when it is generated, and Simulate and the program check find it.
6. Click **OK**.

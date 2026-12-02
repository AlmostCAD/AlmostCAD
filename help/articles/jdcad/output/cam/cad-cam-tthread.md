---
program: jdcad
area: MANUFACTURE
kind: command
commands: [cam.tthread]
keywords: [thread, single point, g76]
related: [cad-guide-cam-turning, cad-cam-generate, cad-cam-simulate, cad-cam-post]
order: 59
---
# Thread

Thread cuts a single point thread on the outside: passes of equal chip area going in along the flank, written as the control's threading cycle.

## How to use it
1. Make a turning setup ([Turning Setup](cmd:cam.setupTurn)) first: the operation goes into the setup picked in the browser.
2. Click {{ui:MANUFACTURE > TURNING > TURNING > Thread}}.
3. In **TOOL**, pick the tool (it takes Threading) and the coolant. The surface speed and feed per revolution start at the tool library's numbers for the setup's material; change them to use your own.
4. Set the options below. The toolpath is worked out while the dialog is open and drawn on the model; the dialog's last line says its time and moves, or what is wrong.
5. Click **OK**. The operation is added to the setup in the browser and its toolpath generated.

Double-click the operation in the browser to edit it. Every distance and angle box takes a parameter or an expression.

## Options
| Option | Section | What it does | Starts at |
| --- | --- | --- | --- |
| Thread | Geometry | A designation (3/4-10 UNC); blank: the one that fits the diameter. | Blank |
| Start (Z) | Geometry | Blank: the part's front face. | Blank |
| Thread Length | Geometry | 0: the straight diameter at the start. | 0" |
| First Cut Depth | Passes | The first pass's depth; each pass after takes the same area of chip. | 0.012" |
| Spring Passes | Passes | Passes again at the full depth. | 1 |
| Name | | The operation's name in the browser. | Thread1, 2 ... |

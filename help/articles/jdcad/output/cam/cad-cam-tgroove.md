---
program: jdcad
area: MANUFACTURE
kind: command
commands: [cam.tgroove]
keywords: [groove, grooving, od groove]
related: [cad-guide-cam-turning, cad-cam-generate, cad-cam-simulate, cad-cam-post]
order: 58
---
# Groove

Groove finds the grooves the turning inserts cannot reach and cuts each with the grooving blade: plunges from the front wall back, 80% of the blade apart, then a finishing pass down the front wall, along the floor and up the back wall. The blade comes in along Z above the bar, then down to 0.05" over the profile under its whole width (a shoulder in front of the groove included), and moves between plunges no lower than that.

## How to use it
1. Make a turning setup ([Turning Setup](cmd:cam.setupTurn)) first: the operation goes into the setup picked in the browser.
2. Click {{ui:MANUFACTURE > TURNING > TURNING > Groove}}.
3. In **TOOL**, pick the tool (it takes Grooving) and the coolant. The surface speed and feed per revolution start at the tool library's numbers for the setup's material; change them to use your own.
4. Set the options below. The toolpath is worked out while the dialog is open and drawn on the model; the dialog's last line says its time and moves, or what is wrong.
5. Click **OK**. The operation is added to the setup in the browser and its toolpath generated.

Double-click the operation in the browser to edit it. Every distance and angle box takes a parameter or an expression.

## Options
| Option | Section | What it does | Starts at |
| --- | --- | --- | --- |
| Peck Depth | Passes | 0: straight in. | 0" |
| Radial Stock to Leave | Passes | Material left on the walls (beside the tool). | 0" |
| Axial Stock to Leave | Passes | Material left on the floors (under the tool). | 0" |
| Name | | The operation's name in the browser. | Groove1, 2 ... |

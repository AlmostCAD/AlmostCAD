---
program: jdcad
area: MANUFACTURE
kind: command
commands: [cam.tfinish]
keywords: [finish turn, od finish, profile finishing]
related: [cad-guide-cam-turning, cad-cam-generate, cad-cam-simulate, cad-cam-post]
order: 57
---
# Profile Finishing

Profile Finishing cuts the front face from the center out and then the whole profile in one pass with the finishing insert, its nose radius allowed for, running on past the part's back.

## How to use it
1. Make a turning setup ([Turning Setup](cmd:cam.setupTurn)) first: the operation goes into the setup picked in the browser.
2. Click {{ui:MANUFACTURE > TURNING > TURNING > Profile Finishing}}.
3. In **TOOL**, pick the tool (it takes Turning (finish), Turning (rough)) and the coolant. The surface speed and feed per revolution start at the tool library's numbers for the setup's material; change them to use your own.
4. Set the options below. The toolpath is worked out while the dialog is open and drawn on the model; the dialog's last line says its time and moves, or what is wrong.
5. Click **OK**. The operation is added to the setup in the browser and its toolpath generated.

Double-click the operation in the browser to edit it. Every distance and angle box takes a parameter or an expression.

## Options
| Option | Section | What it does | Starts at |
| --- | --- | --- | --- |
| Past the Back | Geometry |  | 0.06" |
| Radial Stock to Leave | Passes | Material left on the walls (beside the tool). | 0" |
| Axial Stock to Leave | Passes | Material left on the floors (under the tool). | 0" |
| Tolerance | Passes |  | 0.0005" |
| Name | | The operation's name in the browser. | Profile Finishing1, 2 ... |

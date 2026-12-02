---
program: jdcad
area: MANUFACTURE
kind: command
commands: [cam.tface]
keywords: [face, lathe face]
related: [cad-guide-cam-turning, cad-cam-generate, cad-cam-simulate, cad-cam-post]
order: 55
---
# Face

Face takes the front of the bar back to the part's front face in passes toward the center and past it.

## How to use it
1. Make a turning setup ([Turning Setup](cmd:cam.setupTurn)) first: the operation goes into the setup picked in the browser.
2. Click {{ui:MANUFACTURE > TURNING > TURNING > Face}}.
3. In **TOOL**, pick the tool (it takes Turning (rough), Turning (finish)) and the coolant. The surface speed and feed per revolution start at the tool library's numbers for the setup's material; change them to use your own.
4. Set the options below. The toolpath is worked out while the dialog is open and drawn on the model; the dialog's last line says its time and moves, or what is wrong.
5. Click **OK**. The operation is added to the setup in the browser and its toolpath generated.

Double-click the operation in the browser to edit it. Every distance and angle box takes a parameter or an expression.

## Options
| Option | Section | What it does | Starts at |
| --- | --- | --- | --- |
| Maximum Stepdown | Passes | The most it goes down for each level (the levels are spread evenly). | 0.05" |
| Past Center | Passes |  | 0.01" |
| Axial Stock to Leave | Passes | Material left on the floors (under the tool). | 0" |
| Name | | The operation's name in the browser. | Face1, 2 ... |

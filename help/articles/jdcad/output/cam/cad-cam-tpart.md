---
program: jdcad
area: MANUFACTURE
kind: command
commands: [cam.tpart]
keywords: [part off, cut off, parting]
related: [cad-guide-cam-turning, cad-cam-generate, cad-cam-simulate, cad-cam-post]
order: 61
---
# Part

Part cuts the part off the bar at its back face, slowing down near the center.

## How to use it
1. Make a turning setup ([Turning Setup](cmd:cam.setupTurn)) first: the operation goes into the setup picked in the browser.
2. Click {{ui:MANUFACTURE > TURNING > TURNING > Part}}.
3. In **TOOL**, pick the tool (it takes Parting, Grooving) and the coolant. The surface speed and feed per revolution start at the tool library's numbers for the setup's material; change them to use your own.
4. Set the options below. The toolpath is worked out while the dialog is open and drawn on the model; the dialog's last line says its time and moves, or what is wrong.
5. Click **OK**. The operation is added to the setup in the browser and its toolpath generated.

Double-click the operation in the browser to edit it. Every distance and angle box takes a parameter or an expression.

## Options
| Option | Section | What it does | Starts at |
| --- | --- | --- | --- |
| Part Off At (Z) | Geometry | Blank: the part's back face. | Blank |
| Peck Depth | Passes | How deep each peck goes before the blade backs off a little. | 0" |
| Down to (X, radius) | Passes |  | -0.01" |
| Name | | The operation's name in the browser. | Part1, 2 ... |

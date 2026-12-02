---
program: jdcad
area: MANUFACTURE
kind: command
commands: [cam.tdrill]
keywords: [drill, center drill, on center, peck]
related: [cad-guide-cam-turning, cad-cam-generate, cad-cam-simulate, cad-cam-post]
order: 60
---
# Drilling

Drilling drills on the spindle's axis, with pecks when you give a peck depth.

## How to use it
1. Make a turning setup ([Turning Setup](cmd:cam.setupTurn)) first: the operation goes into the setup picked in the browser.
2. Click {{ui:MANUFACTURE > TURNING > TURNING > Drilling}}.
3. In **TOOL**, pick the tool (it takes Drill (on center)) and the coolant. The surface speed and feed per revolution start at the tool library's numbers for the setup's material; change them to use your own.
4. Set the options below. The toolpath is worked out while the dialog is open and drawn on the model; the dialog's last line says its time and moves, or what is wrong.
5. Click **OK**. The operation is added to the setup in the browser and its toolpath generated.

Double-click the operation in the browser to edit it. Every distance and angle box takes a parameter or an expression.

## Options
| Option | Section | What it does | Starts at |
| --- | --- | --- | --- |
| Depth | Geometry | 0: the hole on the axis. | 0" |
| Peck Depth | Passes | How deep each peck goes before the drill comes back. | 0" |
| Break Through | Passes |  | 0.02" |
| Name | | The operation's name in the browser. | Drilling1, 2 ... |

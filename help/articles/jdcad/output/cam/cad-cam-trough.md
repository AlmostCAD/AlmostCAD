---
program: jdcad
area: MANUFACTURE
kind: command
commands: [cam.trough]
keywords: [rough turn, od rough, profile roughing]
related: [cad-guide-cam-turning, cad-cam-generate, cad-cam-simulate, cad-cam-post]
order: 56
---
# Profile Roughing

Profile Roughing turns the outside diameter along the part in depths of cut, each pass stopping where the profile rises, then makes one pass along the profile leaving the finishing stock. It does not go down into grooves the insert cannot follow (walls steeper than its trailing angle): Groove cuts those.

## How to use it
1. Make a turning setup ([Turning Setup](cmd:cam.setupTurn)) first: the operation goes into the setup picked in the browser.
2. Click {{ui:MANUFACTURE > TURNING > TURNING > Profile Roughing}}.
3. In **TOOL**, pick the tool (it takes Turning (rough)) and the coolant. The surface speed and feed per revolution start at the tool library's numbers for the setup's material; change them to use your own.
4. Set the options below. The toolpath is worked out while the dialog is open and drawn on the model; the dialog's last line says its time and moves, or what is wrong.
5. Click **OK**. The operation is added to the setup in the browser and its toolpath generated.

Double-click the operation in the browser to edit it. Every distance and angle box takes a parameter or an expression.

## Options
| Option | Section | What it does | Starts at |
| --- | --- | --- | --- |
| Depth of Cut | Passes | On the radius. | 0.08" |
| Past the Back | Geometry | How far the profile runs on past the part's back (the part off takes it). | 0.06" |
| Radial Stock to Leave (X) | Passes |  | 0.01" |
| Axial Stock to Leave (Z) | Passes |  | 0.005" |
| Tolerance | Passes |  | 0.0005" |
| Name | | The operation's name in the browser. | Profile Roughing1, 2 ... |

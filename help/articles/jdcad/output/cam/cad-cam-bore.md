---
program: jdcad
area: MANUFACTURE
kind: command
commands: [cam.bore]
keywords: [bore, helical bore, circular pocket]
related: [cad-guide-cam-milling, cad-cam-generate, cad-cam-simulate, cad-cam-post]
order: 47
---
# Bore

Bore opens holes bigger than the tool with a helix down the wall and a full circle at the bottom, then back to the middle and out.

## How to use it
1. Make a setup ([Setup](cmd:cam.setup)) first: the operation goes into the setup picked in the browser.
2. Click {{ui:MANUFACTURE > MILLING > 2D > Bore}}.
3. In **TOOL**, pick the tool (it takes Flat end mill, Bull nose end mill) and the coolant. The spindle speed and cutting feed start at the tool library's numbers for the setup's material; change them to use your own.
4. Set the options below. The toolpath is worked out while the dialog is open and drawn on the model; the dialog's last line says its time and moves, or what is wrong.
5. Click **OK**. The operation is added to the setup in the browser and its toolpath generated.

Double-click the operation in the browser to edit it. Every distance and angle box takes a parameter or an expression.

## Options
| Option | Section | What it does | Starts at |
| --- | --- | --- | --- |
| Holes | Geometry | Holes are found by their round faces along the tool axis. Every hole, By diameter, Picked. | Every hole |
| Smallest Diameter | Geometry | The smallest hole diameter taken. | 0" |
| Largest Diameter | Geometry | The largest hole diameter taken. | 10" |
| Hole Faces | Geometry | The faces picked (shown when the choice above asks for them). | None |
| Pitch Depth | Passes | How far the helix goes down each turn. | 0.04" |
| Break Through | Passes |  | 0.02" |
| Radial Stock to Leave | Passes | Material left on the walls (beside the tool). | 0" |
| Axial Stock to Leave | Passes | Material left on the floors (under the tool). | 0" |
| Direction | Passes | Climb, Conventional. | Climb |
| Name | | The operation's name in the browser. | Bore1, 2 ... |

## Heights
| Height | Starts at |
| --- | --- |
| Clearance Above Retract | 0.4" above the retract height: where the tool comes in and leaves. |
| Retract Height | Stock top + 0.2": the tool rises to it between cuts. |
| Feed Height Above Top | 0.1": the tool comes down fast to this above the material, then feeds. |
| Top Height | Stock top. |
| Bottom Height | Selection (the floor picked or found; the model's bottom when there is none). |

Each height is taken **From** the stock's top or bottom, the model's top or bottom, the selection or the WCS origin, plus an offset.

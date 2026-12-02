---
program: jdcad
area: MANUFACTURE
kind: command
commands: [cam.adaptive2d]
keywords: [adaptive, hsm, trochoidal, constant engagement, roughing]
related: [cad-guide-cam-milling, cad-cam-generate, cad-cam-simulate, cad-cam-post]
order: 41
---
# 2D Adaptive

2D Adaptive clears pockets, picked floors or the outside of the part level by level. Its passes are rings walked out from where the tool is already free, never more than the Optimal Load apart, so the tool takes the same light step sideways all the way and can cut deep. Where there is no way in from outside the stock it goes down on a helix in the middle of the pocket; the wall is gone round last.

## How to use it
1. Make a setup ([Setup](cmd:cam.setup)) first: the operation goes into the setup picked in the browser.
2. Click {{ui:MANUFACTURE > MILLING > 2D > 2D Adaptive}}.
3. In **TOOL**, pick the tool (it takes Flat end mill, Bull nose end mill) and the coolant. The spindle speed and cutting feed start at the tool library's numbers for the setup's material; change them to use your own.
4. Set the options below. The toolpath is worked out while the dialog is open and drawn on the model; the dialog's last line says its time and moves, or what is wrong.
5. Click **OK**. The operation is added to the setup in the browser and its toolpath generated.

Double-click the operation in the browser to edit it. Every distance and angle box takes a parameter or an expression.

## Options
| Option | Section | What it does | Starts at |
| --- | --- | --- | --- |
| Pockets | Geometry | Every pocket, Floors picked, Outside the part. | Every pocket |
| Floors | Geometry | The faces picked (shown when the choice above asks for them). | None |
| Optimal Load | Passes | The most the tool takes sideways: the passes keep to it. | From the tool's size |
| Multiple Depths | Passes | Cut in levels down to the bottom, no deeper than the stepdown each; off: one pass at the bottom. | On |
| Maximum Stepdown | Passes | The most it goes down for each level (the levels are spread evenly). | From the tool's size |
| Radial Stock to Leave | Passes | Material left on the walls (beside the tool). | 0" |
| Axial Stock to Leave | Passes | Material left on the floors (under the tool). | 0" |
| Direction | Passes | Climb, Conventional. | Climb |
| Tolerance | Passes | How closely the toolpath follows the model (lines and arcs within it). | 0.001" |
| Helix Radius | Linking | The radius of the helix the tool goes down on where there is no way in from outside. | From the tool's size |
| Ramp Angle | Linking | How steeply the tool goes down along a helix or a ramp. | 2° |
| Name | | The operation's name in the browser. | 2D Adaptive1, 2 ... |

## Heights
| Height | Starts at |
| --- | --- |
| Clearance Above Retract | 0.4" above the retract height: where the tool comes in and leaves. |
| Retract Height | Stock top + 0.2": the tool rises to it between cuts. |
| Feed Height Above Top | 0.1": the tool comes down fast to this above the material, then feeds. |
| Top Height | Stock top. |
| Bottom Height | Selection (the floor picked or found; the model's bottom when there is none). |

Each height is taken **From** the stock's top or bottom, the model's top or bottom, the selection or the WCS origin, plus an offset.

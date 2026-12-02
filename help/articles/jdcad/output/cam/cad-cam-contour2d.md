---
program: jdcad
area: MANUFACTURE
kind: command
commands: [cam.contour2d]
keywords: [profile, contour, outside, cut out, tabs, cutter compensation]
related: [cad-guide-cam-milling, cad-cam-generate, cad-cam-simulate, cad-cam-post]
order: 43
---
# 2D Contour

2D Contour runs the tool along the outside of the part, or along the walls of pockets, in depths down to the bottom. It comes on and off the wall on arcs from the free side and can leave tabs on a through cut.

Each pass starts in the middle of a side (the longest one with room for the lead arcs), never at a corner: an arc at a pocket's corner would swing into the next wall.

## How to use it
1. Make a setup ([Setup](cmd:cam.setup)) first: the operation goes into the setup picked in the browser.
2. Click {{ui:MANUFACTURE > MILLING > 2D > 2D Contour}}.
3. In **TOOL**, pick the tool (it takes Flat end mill, Bull nose end mill, Ball end mill) and the coolant. The spindle speed and cutting feed start at the tool library's numbers for the setup's material; change them to use your own.
4. Set the options below. The toolpath is worked out while the dialog is open and drawn on the model; the dialog's last line says its time and moves, or what is wrong.
5. Click **OK**. The operation is added to the setup in the browser and its toolpath generated.

Double-click the operation in the browser to edit it. Every distance and angle box takes a parameter or an expression.

## Options
| Option | Section | What it does | Starts at |
| --- | --- | --- | --- |
| Contour | Geometry | Outside of the part, Every pocket's walls, Walls round floors picked. | Outside of the part |
| Floors | Geometry | The faces picked (shown when the choice above asks for them). | None |
| Compensation | Passes | In control: the program follows the part line and the control offsets by the tool (G41 / G42 with D). The part line keeps a pocket's sharp corners. GRBL has no cutter compensation: its post refuses In control and Wear (use In computer). In computer, In control, Wear. | In computer |
| Multiple Depths | Passes | Cut in levels down to the bottom, no deeper than the stepdown each; off: one pass at the bottom. | On |
| Maximum Stepdown | Passes | The most it goes down for each level (the levels are spread evenly). | From the tool's size |
| Finishing Passes | Passes | Passes along the wall at the full depth after the roughing levels. | 0 |
| Finishing Stepover | Passes | The roughing levels leave this on the wall; the finishing passes take it off. | 0.01" |
| Tabs | Passes | Bridges left on the bottom of an outside contour so the part stays put. | Off |
| Number of Tabs | Passes | How many tabs, spread evenly round the contour. | 4 |
| Tab Width | Passes | The tab's length along the wall (the tool clears it by its radius each side). | 0.25" |
| Tab Height | Passes | How much the tab stands above the bottom. | 0.0625" |
| Radial Stock to Leave | Passes | Material left on the walls (beside the tool). | 0" |
| Axial Stock to Leave | Passes | Material left on the floors (under the tool). | 0" |
| Direction | Passes | Climb, Conventional. | Climb |
| Tolerance | Passes | How closely the toolpath follows the model (lines and arcs within it). | 0.001" |
| Lead Radius | Linking | The arc the tool comes onto and leaves the wall along. In control the arcs are made at least a little bigger than the tool's radius (1.1 times it plus 0.005"): the control offsets them by the radius, and an arc no bigger than it stops the machine with an alarm. Where the arcs have no room (a narrow pocket), In computer makes them smaller until they fit; In control cannot, so the dialog warns: use a smaller tool or In computer. | From the tool's size |
| Ramp | Linking | Down along the contour from the level above, not straight down: round the contour as many times as the ramp angle needs, then on round to the start at the depth. The tool never leaves the contour. | Off |
| Ramp Angle | Linking | How steeply the tool goes down along a helix or a ramp. | 2° |
| Name | | The operation's name in the browser. | 2D Contour1, 2 ... |

## Heights
| Height | Starts at |
| --- | --- |
| Clearance Above Retract | 0.4" above the retract height: where the tool comes in and leaves. |
| Retract Height | Stock top + 0.2": the tool rises to it between cuts. |
| Feed Height Above Top | 0.1": the tool comes down fast to this above the material, then feeds. |
| Top Height | Stock top. |
| Bottom Height | Selection (the floor picked or found; the model's bottom when there is none). |

Each height is taken **From** the stock's top or bottom, the model's top or bottom, the selection or the WCS origin, plus an offset.

---
program: jdcad
area: MANUFACTURE
kind: command
commands: [cam.slot]
keywords: [slot, keyway]
related: [cad-guide-cam-milling, cad-cam-generate, cad-cam-simulate, cad-cam-post]
order: 44
---
# Slot

Slot mills a slot as wide as the tool straight down its middle, ramping down the slot level by level. A straight slot's middle, ends and width are read from the floor picked (its own outline, to the ten-thousandth); a curved slot's from the grid. Each level ramps back and forth along the slot, never steeper than the Ramp Angle, then runs the whole slot once at its depth. A slot wider than the tool (by more than 0.002") is cleared as a pocket; a tool wider than the slot is refused in words.

## How to use it
1. Make a setup ([Setup](cmd:cam.setup)) first: the operation goes into the setup picked in the browser.
2. Click {{ui:MANUFACTURE > MILLING > 2D > Slot}}.
3. In **TOOL**, pick the tool (it takes Flat end mill) and the coolant. The spindle speed and cutting feed start at the tool library's numbers for the setup's material; change them to use your own.
4. Set the options below. The toolpath is worked out while the dialog is open and drawn on the model; the dialog's last line says its time and moves, or what is wrong.
5. Click **OK**. The operation is added to the setup in the browser and its toolpath generated.

Double-click the operation in the browser to edit it. Every distance and angle box takes a parameter or an expression.

## Options
| Option | Section | What it does | Starts at |
| --- | --- | --- | --- |
| Slot Floors | Geometry | The floor of each slot, picked on the model. | None |
| Multiple Depths | Passes | Cut in levels down to the bottom, no deeper than the stepdown each; off: one pass at the bottom. | On |
| Maximum Stepdown | Passes | The most it goes down for each level (the levels are spread evenly). | From the tool's size |
| Axial Stock to Leave | Passes | Material left on the floors (under the tool). | 0" |
| Tolerance | Passes | How closely the toolpath follows the model (lines and arcs within it). | 0.001" |
| Ramp Angle | Linking | How steeply the tool goes down along a helix or a ramp. | 2° |
| Name | | The operation's name in the browser. | Slot1, 2 ... |

## Heights
| Height | Starts at |
| --- | --- |
| Clearance Above Retract | 0.4" above the retract height: where the tool comes in and leaves. |
| Retract Height | Stock top + 0.2": the tool rises to it between cuts. |
| Feed Height Above Top | 0.1": the tool comes down fast to this above the material, then feeds. |
| Top Height | Stock top. |
| Bottom Height | Selection (the floor picked or found; the model's bottom when there is none). |

Each height is taken **From** the stock's top or bottom, the model's top or bottom, the selection or the WCS origin, plus an offset.

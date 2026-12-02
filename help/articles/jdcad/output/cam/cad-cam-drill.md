---
program: jdcad
area: MANUFACTURE
kind: command
commands: [cam.drill]
keywords: [drill, peck, tap, spot, canned cycle, g81, g83, g84]
related: [cad-guide-cam-milling, cad-cam-generate, cad-cam-simulate, cad-cam-post]
order: 49
---
# Drill

Drill makes holes with the drilling cycles the control has: drill, counterbore with a dwell, deep peck, chip break, tap, and two boring cycles. It finds the holes by their round faces along the tool axis: every hole, the ones of a diameter range, or the ones you pick. The holes are taken in a short order.

## How to use it
1. Make a setup ([Setup](cmd:cam.setup)) first: the operation goes into the setup picked in the browser.
2. Click {{ui:MANUFACTURE > MILLING > DRILLING > Drill}}.
3. In **TOOL**, pick the tool (it takes Drill, Spot drill, Tap, Flat end mill) and the coolant. The spindle speed and cutting feed start at the tool library's numbers for the setup's material; change them to use your own.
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
| Cycle | Passes | Drill (G81), Counterbore, dwell (G82), Deep peck (G83), Chip break (G73), Tap (G84), Bore, feed out (G85), Bore, stop and rapid out (G86). | Drill (G81) |
| Peck Depth | Passes | How deep each peck goes before the drill comes back. | From the tool's size |
| Dwell (s) | Passes |  | 0.25 |
| Depth | Passes | 0: the hole's own depth. | 0" |
| Drill Tip Through Bottom | Passes |  | On |
| Break Through | Passes |  | 0.02" |
| Spot Diameter | Passes | A spot drill's mark across (0: 0.6 of the hole). | 0" |
| Retract | Heights | To the retract height (G98), To the R plane (G99). | To the retract height (G98) |
| Name | | The operation's name in the browser. | Drill1, 2 ... |

## Heights
| Height | Starts at |
| --- | --- |
| Clearance Above Retract | 0.4" above the retract height: where the tool comes in and leaves. |
| Retract Height | Stock top + 0.2": the tool rises to it between cuts. |
| Feed Height Above Top | 0.1": the tool comes down fast to this above the material, then feeds. |
| Top Height | Stock top. |
| Bottom Height | Selection (the floor picked or found; the model's bottom when there is none). |

Each height is taken **From** the stock's top or bottom, the model's top or bottom, the selection or the WCS origin, plus an offset.

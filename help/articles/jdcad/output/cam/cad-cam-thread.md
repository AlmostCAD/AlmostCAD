---
program: jdcad
area: MANUFACTURE
kind: command
commands: [cam.thread]
keywords: [thread mill, thread milling, helical thread]
related: [cad-guide-cam-milling, cad-cam-generate, cad-cam-simulate, cad-cam-post]
order: 46
---
# Thread

Thread mills a thread with a thread mill on a helix, one turn a pitch: inside a hole from the bottom up, or round a boss from the top down. The thread comes from the thread library.

## How to use it
1. Make a setup ([Setup](cmd:cam.setup)) first: the operation goes into the setup picked in the browser.
2. Click {{ui:MANUFACTURE > MILLING > 2D > Thread}}.
3. In **TOOL**, pick the tool (it takes Thread mill) and the coolant. The spindle speed and cutting feed start at the tool library's numbers for the setup's material; change them to use your own.
4. Set the options below. The toolpath is worked out while the dialog is open and drawn on the model; the dialog's last line says its time and moves, or what is wrong.
5. Click **OK**. The operation is added to the setup in the browser and its toolpath generated.

Double-click the operation in the browser to edit it. Every distance and angle box takes a parameter or an expression.

## Options
| Option | Section | What it does | Starts at |
| --- | --- | --- | --- |
| Outside Thread (Boss) | Geometry | On: thread round bosses (outside); off: in holes. | Off |
| Holes or Bosses | Geometry | Holes are found by their round faces along the tool axis. Every hole, By diameter, Picked. | Every hole |
| Smallest Diameter | Geometry | The smallest hole diameter taken. | 0" |
| Largest Diameter | Geometry | The largest hole diameter taken. | 10" |
| Hole Faces | Geometry | The faces picked (shown when the choice above asks for them). | None |
| Thread | Geometry | A designation (1/4-20 UNC); blank: the one that fits each hole. | Blank |
| Thread Length | Geometry | 0: the whole hole. | 0" |
| Radial Passes | Passes | The thread's depth cut in this many passes. | 1 |
| Radial Stock to Leave | Passes | Material left on the walls (beside the tool). | 0" |
| Name | | The operation's name in the browser. | Thread1, 2 ... |

## Heights
| Height | Starts at |
| --- | --- |
| Clearance Above Retract | 0.4" above the retract height: where the tool comes in and leaves. |
| Retract Height | Stock top + 0.2": the tool rises to it between cuts. |
| Feed Height Above Top | 0.1": the tool comes down fast to this above the material, then feeds. |
| Top Height | Stock top. |
| Bottom Height | Selection (the floor picked or found; the model's bottom when there is none). |

Each height is taken **From** the stock's top or bottom, the model's top or bottom, the selection or the WCS origin, plus an offset.

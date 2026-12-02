---
program: jdcad
area: MANUFACTURE
kind: command
commands: [cam.setup]
keywords: [new setup, wcs, work offset, stock, g54, fixture]
related: [cad-guide-cam-milling, cad-guide-cam-turning]
order: 20
---
# Setup

A setup says what a program machines on the mill: the machine, the model and the fixtures, the stock round the model and where the program's zero (the WCS) sits.

## How to use it
1. Click {{ui:MANUFACTURE > MILLING > SETUP > Setup}}.
2. In **MACHINE**, pick the machine (its travel, top speed and tool changer are shown under it), its post and the material.
3. In **WORK COORDINATE SYSTEM**, pick the tool axis (Z up by default), whether the origin sits on the stock's box or the model's box, the box level (Top, Middle, Bottom), the box point (Front left by default; Center, Back right ...), Flip X Axis and the work offset (G54 to G59).
4. In **MODEL**, pick the bodies to machine (none picked: every body that is not a fixture) and the fixtures (vise jaws, clamps) the tool and its holder must miss.
5. In **STOCK**, pick the mode: a relative size box (Side Offset 1/16", Top Offset 0.05", Bottom Offset 0" at the start), a relative size cylinder (Radial Offset) or a body you modeled as the stock.
6. In **MACHINE PLACEMENT**, say where the WCS sits in the machine (its X and Y in the machine's travel, and how high above the table): the program check uses it to see the program stays in the machine's travel.
7. In **PROGRAM**, the program number (1001 at the start) and its name.
8. Click **OK**. The stock and the WCS's axes are drawn while the dialog is open.

The setup is kept with the design. Double-click it in the browser to edit it.

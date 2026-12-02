---
program: jdcad
area: PRINT
kind: guide
commands: [print.settings, print.addParts, print.orient, print.supports, print.arrange, print.check, print.split, print.slice, print.gcode, print.3mf, print.printers, print.materials, print.showPlate, print.showDesign]
keywords: [3d printing, fff, fdm, slicer, klipper, print a part, print prep, plates, large format]
related: [cad-print-settings, cad-print-addparts, cad-print-orient, cad-print-supports, cad-print-arrange, cad-print-check, cad-print-split, cad-print-slice, cad-print-gcode, cad-print-3mf, cad-guide-mesh-tools]
order: 1
---
# 3D printing

The PRINT workspace (after CUT in the workspace menu) prints the design's parts on an FFF printer. Its canvas is the printer's bed and build volume with the plate's parts on it, and once sliced, the layers. What you set up is kept with the design; the printers and materials you make are kept in Preferences.

## Set up
1. [Print Settings](cmd:print.settings): the printer, the material, layer height, walls, infill and skirt or brim. Make your own printers and materials in [Printer Profiles](cmd:print.printers) and [Material Profiles](cmd:print.materials): the start and end G-code are your printer's own (PRINT_START and PRINT_END on Klipper).
2. [Add Parts](cmd:print.addParts): pick bodies in the design; they are arranged on the bed.
3. [Orientation](cmd:print.orient): Automatic picks the way with the least support.
4. [Supports](cmd:print.supports): tree or bar, under faces past the overhang angle (lit red while the dialog is open).
5. [Arrange](cmd:print.arrange): packs the parts, on more plates when one bed is not enough. Plate buttons in the panel and the browser switch plates.

## On the bed
- Click a part to pick it; drag it across the bed (let go past the edge and it stops at the edge); **R** turns it 90° (Shift+R back); **Delete** takes it off the plate. Each change is one undo step.
- **Plate View** and **Design View** (SETUP › DISPLAY) switch between the bed and the design.

## Check
[Check](cmd:print.check) lists what stands in the way: open meshes (Repair them in DESIGN's MESH tab), parts off the bed, overhangs with supports off, and once sliced, walls thinner than the nozzle. A part bigger than the bed (a 36 in duct part on an 11 13/16 in (300 mm) bed) stays on the plate shown so Check and Slice say so, and is cut in two with dowel pins by [Split for Bed](cmd:print.split).

## Slice and print
- [Slice](cmd:print.slice) shows the time, filament (feet and inches), weight and cost, and the layers with the slider; you can keep working while it slices.
- [Export G-code](cmd:print.gcode) writes the file for the printer, checked before it is written.
- [Export 3MF Project](cmd:print.3mf) writes the plate for another slicer, placed, turned and with its settings.

## Why a workspace of its own
As CUT is for the cutting tables, PRINT is for the printers: its own canvas and its own data beside the design, so setting up a print never changes the model.

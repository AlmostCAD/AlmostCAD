---
program: jdcad
area: PRINT
kind: command
commands: [print.settings]
keywords: [printer, material, layer height, walls, infill, gyroid, skirt, brim, pla, petg, abs, asa, pa-cf]
related: [cad-guide-printing, cad-print-slice, cad-print-settings]
order: 10
---
# Print Settings

Print Settings picks the printer and the material for the design and how it is printed. They are kept with the design; changing them is one undo step.

## How to use it
1. Click **Print Settings**, or double-click the printer or material in the browser.
2. Pick the **Printer** and **Material**, set the layers, infill and adhesion, and click **OK**.

## Options
- **Printer**: the starting printers are the **300 mm Klipper printer** (a bed about 11 13/16 in square and as high, 0.4 mm (0.016 in) nozzle) and a large-format machine about 36 x 36 in (0.8 mm nozzle; check its numbers in Printer Profiles first). Your own come from Printer Profiles.
- **Material**: PLA, PETG, ABS, ASA and PA-CF to start, and your own from Material Profiles.
- LAYERS: **Layer Height (mm)** (0.2; at most 80% of the nozzle), **First Layer (mm)** (0.25), **Walls** (2), **Top Layers** (4), **Bottom Layers** (3). The layer heights are in millimeters, as printers set them; the line under them gives them in inches (0.2 mm is 0.008 in) with the nozzle.
- INFILL: **Density (%)** (15) and **Pattern**: **Grid** (lines both ways each layer), **Gyroid** (a wave that shifts from layer to layer) or **Lines** (one way each layer, turned a quarter turn from the layer below). Each pattern puts down the share of plastic asked inside the walls: 20% is a fifth of the room there. At 100% every pattern is laid solid, like the top and bottom layers.
- ADHESION: **Type** **Skirt** (loops round the parts at **Skirt Distance**, 0.157 in (4 mm), **Skirt Loops** 2), **Brim** (**Brim Width** 0.236 in (6 mm), touching the parts) or **None**. Skirt Distance and Brim Width are in inches and take parameters and expressions.

## When it refuses
- A layer height over 80% of the nozzle, a first layer over 90% of it, walls outside 1 to 20, top or bottom layers outside 0 to 50, or a density outside 0 to 100 is refused in the dialog's message.

## Where it is
{{ui:PRINT › SETUP › PRINTER}}

{{show:print.settings}}

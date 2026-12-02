---
program: jdcad
area: PRINT
kind: command
commands: [print.printers]
keywords: [bed size, build volume, nozzle, start gcode, end gcode, print_start, print_end, klipper, acceleration, retraction]
related: [cad-guide-printing, cad-print-slice, cad-print-settings]
order: 11
---
# Printer Profiles

Printer Profiles keeps your printers: the bed and build height, nozzle and filament, speeds and acceleration, retraction and Z hop, and the start and end G-code. Saving a starting printer keeps your own copy of it in Preferences; it is not part of the design.

## How to use it
1. Click **Printer Profiles** (SETUP › PRINTER's menu).
2. Pick the printer in **Printer**, change its numbers, and click **OK**. **Save as New** keeps it as another printer.

## Options
- **Bed X**, **Bed Y**, **Height**: in inches (the 300 mm Klipper printer's bed shows 11.811 in; they take parameters and expressions).
- **Nozzle**, **Filament** (mm), **Max Speed**, **Travel Speed** (mm/s), **Acceleration** (mm/s²), **Retraction** (mm), **Retraction Speed** (mm/s), **Z Hop** (mm): in millimeters, as printers set them; the line under the fields gives each in inches (inches a second for the speeds).
- **Start G-code** and **End G-code**: the lines that start and end each print, as they go to the printer. The starting printers use Klipper's macros: `PRINT_START EXTRUDER={nozzle_temp} BED={bed_temp}` and `PRINT_END`. The words in braces are filled in: {nozzle_temp}, {bed_temp}, {first_nozzle_temp}, {first_bed_temp}, {layer_height}, {material}, {layers}. PRINT_START gets the first layer's temperatures. Neither may be empty, and a word in braces that is not one of these (a typo such as {nozle_temp}) is refused, since it would go to the printer as it is.

## When it refuses
- A number outside its range, or an empty start or end line, is refused.

## Where it is
{{ui:PRINT › SETUP › PRINTER}}

{{show:print.printers}}

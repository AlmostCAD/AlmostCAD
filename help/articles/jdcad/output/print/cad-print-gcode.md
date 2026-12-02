---
program: jdcad
area: PRINT
kind: command
commands: [print.gcode]
keywords: [gcode, g-code, print file, klipper, send to printer]
related: [cad-guide-printing, cad-print-slice, cad-print-settings]
order: 80
---
# Export G-code

Export G-code writes the plate shown as G-code for the printer: the start lines from the printer profile, relative extrusion, each layer numbered for the printer, retraction on travels, the fan from the layer the material says, and the end lines. The plate is sliced first when it is out of date, and the file is checked before it is written: every layer there in order, every wall loop closed, each line's plastic what its width, height and length need, nothing off the bed, every travel retracted.

## How to use it
1. Click **Export G-code...** and pick where to save it.

## When it refuses
- A file that fails its check is not written: the message says what failed.

## Where it is
{{ui:PRINT › PRINT › EXPORT}}

{{show:print.gcode}}

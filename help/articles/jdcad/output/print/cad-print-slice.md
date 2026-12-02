---
program: jdcad
area: PRINT
kind: command
commands: [print.slice]
keywords: [slicer, layers, toolpath, preview layers, estimate, print time, filament used]
related: [cad-guide-printing, cad-print-slice, cad-print-settings]
order: 70
---
# Slice

Slice turns the plate's parts into layers of paths: walls (the outer one last), solid top and bottom layers, infill, supports and the skirt or brim. The PRINT panel then shows the time, the filament (length, weight, cost), the layers, and the G-code check; the slider shows the layers up to the one picked, each kind of path in its color. The layer's height is shown in inches with millimeters beside it; the filament length in feet and inches (meters in its tip), the weight in grams and ounces.

## How to use it
1. Click **Slice**. The slice is made beside the rest of the program: you can keep working while it runs. The panel shows how far along it is; **Cancel** ends it and leaves the plate as it was.
2. Drag the slider in PREVIEW to go up through the layers. **Show Layers** off shows the parts again.

## When it refuses
- Nothing on the plate, or a check that is an Error (an open mesh, a part off the bed or too big for the bed), stops it with the reason.

## Where it is
{{ui:PRINT › PRINT › SLICE}}

{{show:print.slice}}

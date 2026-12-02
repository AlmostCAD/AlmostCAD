---
program: jdcad
area: PRINT
kind: command
commands: [print.materials]
keywords: [temperature, filament, fan, cooling, speed, retraction, density, cost]
related: [cad-guide-printing, cad-print-slice, cad-print-settings]
order: 12
---
# Material Profiles

Material Profiles keeps your materials: temperatures, fan, speeds, flow, retraction, density and cost per kilogram. The starting values are published typical ones: check them against the spool.

## How to use it
1. Click **Material Profiles**.
2. Pick the material, change its numbers, and click **OK**. **Save as New** keeps it as another material.

## Options
- The dialog shows temperatures in °C, speeds in mm/s and retraction in mm, as printers set them; the line under the fields gives the speeds in inches a second and the retraction in inches.
- **Nozzle (°C)**, **First Layer Nozzle (°C)**, **Bed (°C)**, **Fan (%)** (from the layer the material says; ABS and PA-CF run with the fan off), **Outer Wall Speed (mm/s)**, **Wall Speed (mm/s)**, **Infill Speed (mm/s)**, **First Layer Speed (mm/s)**, **Max Flow (mm³/s)** (a line's speed is held under it), **Retraction (mm)**, **Density (g/cm³)** (for the weight), **Cost ($/kg)**.

## When it refuses
- A number outside its range is refused.

## Where it is
{{ui:PRINT › SETUP › PRINTER}}

{{show:print.materials}}

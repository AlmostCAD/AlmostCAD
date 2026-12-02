---
program: jdcad
area: DESIGN
kind: command
commands: [config.export]
keywords: [export configurations, export all sizes, batch export, STEP per configuration, STL per configuration, DXF per configuration, flat pattern per size]
related: [cad-guide-configurations, cad-config-configure]
order: 42
---
# Export Configurations…

Export Configurations writes every configuration of the design, or the ones you tick, to files in one go.

## How to use it
1. Click **Export Configurations…** ({{ui:DESIGN › UTILITIES › CONFIGURE}} menu, or the EXPORT menus).
2. Under **Configurations**, tick the ones to export. All are ticked at the start; **All / None** ticks or clears them all.
3. Under **Files**, tick **STEP** (ticked at the start), **STL** and **Flat pattern DXF (each sheet metal body)**.
4. Click **Export** and choose a folder. In the web version each file downloads.

## The files
- Each file is named after the design and the configuration: "Plate 30x14.step".
- STEP and STL hold the bodies shown in that configuration.
- A flat pattern DXF is written for each sheet metal body, with the shop's DXF settings. When there are several, the body's name is added: "Plate 30x14 Flange1.dxf".
- When files with those names are already in the folder, AlmostCAD asks: **Replace** or **Keep Them**.

## What you see
- A note for each configuration as it is built.
- When it is done, the design goes back to the configuration it showed. The export is not an undo step.
- A configuration with no sheet metal body to flatten, or with no bodies shown, is listed as skipped.

## When it can't be used
The command is grey until the design has configurations: "This design has no configurations: Configure adds them".

## Where it is
{{ui:DESIGN › UTILITIES › CONFIGURE}}

{{show:config.export}}

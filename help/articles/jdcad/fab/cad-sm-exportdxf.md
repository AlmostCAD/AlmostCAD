---
program: jdcad
area: DESIGN
kind: command
commands: [sm.exportDxf]
keywords: [dxf, plasma file, export blank, send to plasma, flat dxf, cut file]
related: [cad-guide-flat-patterns, cad-guide-sheet-metal-basics, cad-flat-exportdxf, cad-sm-flat]
order: 110
---
# Export Flat Pattern DXF…

Export Flat Pattern DXF… saves the flat blank of a sheet metal body as a DXF file for the plasma table.

## How to use it
1. Select a sheet metal body (or leave nothing selected: AlmostCAD uses the first sheet metal body).
2. Click **Export Flat Pattern DXF…**.
3. In the **EXPORT FLAT PATTERN DXF** window, tick what you want in the file (see the table).
4. Click **Export** and pick a name and folder. The default name is the body's name plus "flat".

If you are already in the flat pattern, it exports that blank. With no sheet metal body you get "No sheet metal body to export".

## Options
| Option | What it does |
| --- | --- |
| Rotate so the longest straight edge runs along X | Turns the part so it lies square to the table. On by default. |
| Bend lines (BEND_UP / BEND_DOWN layers) | Draws the bend lines. On by default. |
| Bend extent lines | Draws where each bend starts and ends. Off by default. |
| Bend notes (UP/DN, angle, radius) on TEXT | Writes a note at each bend. Off by default. |
| Part mark on ETCH | Etches the part name inside the blank. |
| Bend scribe marks on ETCH | Short ticks at both ends of each bend line. |
| Units | **Inches** or **Millimeters**. |

The window also shows the size, the cutouts and the bends, and what the clean-up removed (lines drawn twice).

## Layers
OUTER_PROFILES, INTERIOR_PROFILES, BEND_UP, BEND_DOWN, BEND_EXTENTS, ETCH and TEXT. They use the same names as AlmostCAM.

## Tips
- The layers keep outlines, bend lines and etch marks apart, so you can choose what the table does with each.
- More in [Flat patterns](help:cad-guide-flat-patterns).

## Where it is
{{ui:DESIGN › SHEET METAL › EXPORT}}

{{show:sm.exportDxf}}

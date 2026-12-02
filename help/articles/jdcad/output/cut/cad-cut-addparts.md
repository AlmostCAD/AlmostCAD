---
program: jdcad
area: CUT
kind: command
commands: [cut.addParts]
keywords: [parts list, nest parts, flat pattern, plate, dxf, sketch profile, quantity, grain, rotation, priority, almostvector]
related: [cad-guide-cut-nesting, cad-cut-editpart, cad-cut-nest]
order: 10
---
# Add Parts

Add Parts puts parts on the cutting list: sheet metal parts by their flat patterns, flat plates, closed sketch profiles and the closed outlines of DXF files. Each part keeps its link to where it came from: when the design changes, the part changes with it and its nest is marked out of date.

## How to use it
1. Click {{ui:CUT > NEST > PARTS > Add Parts}}. The design is shown so you can pick from it.
2. Click what to cut in the **Objects** box:
   - a sheet metal part (a click on any face of it adds its flat pattern),
   - a face of a flat plate (the plate is read the way that face lies, its thickness with it),
   - a closed sketch profile (its holes come with it).
   A body row in the browser can be picked too: a sheet metal body adds its flat pattern, any other body the plate it is, lying on its biggest flat face.
3. To cut outlines from a drawing, click **From DXF File…** and open a DXF. Every closed outline on its cut layers becomes a part; lines on ETCH, TEXT, construction and bend layers are marks and are left out. DXF files from AlmostVector read the same way. The file is kept in the design.
4. Set the **Quantity**, **Material**, **Thickness**, **Rotation** and **Priority**.
5. Small pictures of the outlines show each part's size before you add it.
6. Click **OK**. If you were looking at the nest picture, it comes back.

## Options
| Option | What it does |
| --- | --- |
| Objects | The sheet metal parts, plate faces and sketch profiles to add. |
| From DXF File… | Adds the closed outlines of a DXF file, one part each. |
| Name | The part's name. Blank: the body's, the sketch's or the file's name. With several parts picked, each gets the name and a number. |
| Quantity | How many to cut, 1 to 10,000. Starts at 1. |
| Material | Galvanized steel, Stainless steel, Aluminum or Carbon steel plate. Starts at Galvanized steel. |
| Thickness | **From the design** (the sheet metal rule's thickness, or the plate's), or a gauge or plate thickness of the material. A sketch profile or a DXF outline has no thickness: pick one. |
| Rotation | **Free**: the part may turn by the nest's rotation step. **0 or 180 only**: it keeps its grain and may only turn over end for end. **None (as drawn)**: it stays as drawn. |
| Priority | 1 is nested first, 9 last, 5 is normal. |

> Note: "From the design" picks the material's gauge when the design's thickness is within 0.003 in of it. The part keeps following the design: make the plate thicker, or change the sheet metal rule, and the part takes the new thickness (and, for a flat pattern cut from its rule's material, the rule's new material) and moves to that material and thickness's nest; the nest it was in is then out of date.

Parts of the same material and thickness are nested together: see [Nesting parts on sheets](help:cad-guide-cut-nesting).

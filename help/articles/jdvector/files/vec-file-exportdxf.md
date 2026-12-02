---
program: jdvector
area: File menu
kind: command
commands: [file.exportDxf]
keywords: [dxf, plasma table, cnc file, cut file, arcs, close gaps]
related: [vec-guide-dxf, vec-guide-export, vec-troubleshoot-plasma-gaps]
order: 180
---
# Export DXF

Writes the drawing as a DXF file for the plasma table. Arcs stay true arcs.

## How to use it
1. Pick {{ui:File › Export › Export DXF…}}. The **EXPORT DXF** window opens.
2. Pick a **File type**: **Lines and arcs (CNC, R12)** (the default), **Polylines with bulges (R12)** or **Light polylines with bulges (R2000)**.
3. Set the **Curve tolerance** (0.001" at the start) and **Close gaps under** (0.01" at the start). With more than one artboard, pick the **Artboard**.
4. Click **Export**, then pick the folder and name.
5. A **DXF REPORT** window then shows what was written. Click **OK**.

## Tips
- Your choices are remembered for next time.
- **Close gaps under** closes an open outline whose two ends are closer than that. Zero leaves every outline as drawn.
- The report adds a note when outlines are open, since most cutting programs will not cut an open outline as a part.
- The artboard's bottom-left corner is the file's 0, 0. Hidden layers and objects are left out.

## Where it is
{{ui:File › Export › Export DXF…}}

{{show:file.exportDxf}}

---
program: jdcad
kind: guide
commands: []
keywords: [insert step, insert dxf, insert iges, insert brep, insert mesh, insert stl, insert obj, insert 3mf, export iges, export brep, export 3mf, export obj, export step, export stl, export dxf, import, send to shop, share model]
related: [cad-ref-file-formats, cad-guide-files]
order: 3
---
# Insert and export files

## Insert
1. Choose **File > Insert** and Insert STEP…, Insert CAD File…, Insert Mesh… or Insert DXF….
2. STEP is read in the file's own units into the design. **Insert CAD File** also reads IGES and BREP: its **Units** row reads an IGES file in its own units (or the unit you pick), and a BREP file, which carries no units, in millimeters unless you pick another.
3. **Insert Mesh** reads STL, OBJ and 3MF. A 3MF file says its own units; STL and OBJ carry none and are read in millimeters unless you pick another unit in **Units**.
4. A DXF is read in inches. It becomes a new sketch on the XY plane, or goes into the sketch you have open. ETCH, TEXT and bend layers become construction lines.

## Export
1. Pick the bodies to export, or pick none to export every visible body. STL, 3MF and OBJ let you change the list in their window. Mesh bodies cannot go to STEP, IGES or BREP, so they are left out of those.
2. Choose **File > Export** and STEP, IGES, BREP, STL, 3MF, OBJ, Sketch DXF or Flat Pattern DXF (Flat Pattern DXF shows when the design has sheet metal tools loaded). The STL, 3MF and OBJ windows have a **Units** row that starts at millimeters, the unit printers and slicers expect; a 3MF file records its unit. IGES is written in inches and BREP in millimeters.
3. Sketch DXF sends the open or last sketch.

To open one of these files as a design of its own instead, use [Open…](cmd:file.open) or drag it onto the window.

See [which format to use](help:cad-ref-file-formats).

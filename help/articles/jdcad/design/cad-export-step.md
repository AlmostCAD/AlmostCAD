---
program: jdcad
area: DESIGN
kind: command
commands: [export.step]
keywords: [save as step, step file, stp, send to vendor, laser cutter file, 3d export]
related: [cad-export-stl, cad-insert-step, cad-fab-package]
order: 102
---
# Export STEP

Export STEP saves bodies as a 3D .step file that other CAD programs can open.

## How to use it
1. Pick the bodies to send. If you pick none, every body you can see is sent.
2. Click **Export STEP...**.
3. Pick a name and folder. The file name starts as the design name.
4. AlmostCAD says "STEP saved:" and the path.

Each part in the file is named as the browser names its body, like "LIFTING LUG (2)". A letter the file cannot hold (an apostrophe, a backslash, a symbol such as Ø) is written as "_".

If there is nothing to export, it says "Nothing to export". STEP holds solids: mesh bodies are left out and the message says so (if only mesh bodies are picked, nothing is written). [Convert Mesh](cmd:mesh.convert) makes a solid of one first.

## Tips
- With nothing picked, hidden bodies are left out. See [Toggle Visibility](cmd:toggleVis).
- Export STEP is also in the File menu under **Export**.
- To get every file the shop needs in one folder, use [Fab Package](cmd:fab.package).

## Where it is
{{ui:DESIGN › SOLID › EXPORT}} · {{ui:DESIGN › UTILITIES › EXPORT}} · File menu › Export

{{show:export.step}}

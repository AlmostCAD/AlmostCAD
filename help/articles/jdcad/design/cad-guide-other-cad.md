---
program: jdcad
area: DESIGN
kind: guide
commands: [insert.cad, insert.step, insert.mesh, mesh.convert, export.iges, export.3mf]
keywords: [other cad program, switching programs, bring designs over, step, iges, brep, stl, obj, 3mf, file types, open file, migrate, import, export, assemblies, meshes]
related: [cad-insert-cad, cad-insert-step, cad-insert-mesh, cad-mesh-convert, cad-export-iges, cad-export-brep, cad-export-stl, cad-export-3mf, cad-export-obj, cad-guide-components]
order: 20
---
# Bringing designs over from other CAD programs

AlmostCAD opens the files other CAD programs, scanners and 3D print sites give you. This page says what to save from the other program and what you get here.

## What to save from the other program
- **STEP (.step or .stp)**: the best choice. Save each part, or the whole assembly, as STEP (often called "AP214" or "AP242"). Parts keep their names, assemblies keep their components and where each part sits, and the size is right in inches or millimeters.
- **IGES (.igs or .iges)**: when the program has no STEP, or someone sends IGES. Save solids or surfaces. AlmostCAD sews the surfaces into solids.
- **BREP (.brep)**: from programs that write it. It carries no unit: you pick it when you insert.
- Meshes: **STL**, **OBJ** or **3MF** from a scanner, a 3D print site or a modelling program.

AlmostCAD cannot read the other program's own design files. Save STEP from it first.

## Open or insert
- **File › Open...** lists every kind AlmostCAD reads. A CAD file or mesh opens as a new design named after the file, in a tab of its own, not saved yet: **Save** gives it an .ac3d name.
- You can also drop the file on the window, or open it from Windows with **Open with**: it opens the same way.
- To add a file to the design you have open, use [Insert CAD File](cmd:insert.cad), [Insert STEP](cmd:insert.step) or [Insert Mesh](cmd:insert.mesh).

## What you get
- **Solids** from STEP, IGES and BREP. Flat faces, holes and round faces are true planes, cylinders, cones and spheres: Hole, Fillet, Measure and drawings work on them as on parts you drew.
- **Components** from a STEP assembly, named the way the file names them and placed where it puts them (turn off **Keep Assembly Structure** for plain bodies).
- **Mesh bodies** from STL, OBJ and 3MF, in the browser's **Meshes** folder. You can measure them, move them, cut them with Section Analysis and project them into a sketch (the sketch plane's cut through the mesh, or its outline). [Convert Mesh](cmd:mesh.convert) makes a closed mesh a solid.
- The file is kept inside the design. The timeline has one step for it: double-click it to change its options.

## Sending files back
- [Export STEP](cmd:export.step) for any CAD program.
- [Export IGES](cmd:export.iges) or [Export BREP](cmd:export.brep) when that is what is asked for.
- [Export 3MF](cmd:export.3mf) for a 3D printer (units and part names kept), [Export STL](cmd:export.stl) or [Export OBJ](cmd:export.obj) for other mesh programs, with the refinement you pick.

## What it does not read
- The other program's own design files, and .x_t files: save STEP instead.
- DWG drawings in AlmostCAD: export a drawing as DXF. AlmostTakeoff reads DWG drawing sets.

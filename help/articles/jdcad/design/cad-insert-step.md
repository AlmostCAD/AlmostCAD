---
program: jdcad
area: DESIGN
kind: command
commands: [insert.step]
keywords: [import step, bring in step, step file, stp, 3d model import, mcmaster step, vendor model, step assembly, components]
related: [cad-insert-cad, cad-mcm-insert, cad-export-step, cad-insert-dxf, cad-guide-other-cad]
order: 101
---
# Insert STEP

Insert STEP brings a 3D .step model into the design. An assembly comes in as components with their names and placements.

## How to use it
1. Click **Insert STEP...** (open the menu under **INSERT**).
2. Pick a .step or .stp file. The **INSERT STEP** dialog opens and reads it.
3. The line under **Choose File...** says what the file holds and its size. For an assembly it says how many parts, placed parts and components it has.
4. Click **OK**. AlmostCAD adds the model and fits the view to it.

## Options
- **Choose File...**: pick another file.
- **Keep Assembly Structure** (shown for an assembly, on at first): each part and subassembly is a component named the way the file names it, placed where the file puts it. Turn it off to get plain bodies.

## Tips
- The file is read in its own units, inches or millimeters, so it comes in the right size.
- If the file is broken, AlmostCAD says "Could not read" and why.
- A copy of the file is kept inside your .ac3d file, so you can send the design without the original.
- Double-click the step in the timeline to change the options or pick a newer copy of the file.
- IGES and BREP files go in with [Insert CAD File](cmd:insert.cad).
- For hardware, [Insert Part](cmd:part.insert) and [Insert McMaster-Carr Part](cmd:mcm.insert) place the part for you.
- To send your parts out, use [Export STEP](cmd:export.step).

## Where it is
{{ui:DESIGN › SOLID › INSERT}} (open the menu under the group name) · {{ui:DESIGN › UTILITIES › IMPORT}} · File menu › Insert

{{show:insert.step}}

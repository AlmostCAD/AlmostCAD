---
program: jdcad
area: TAKEOFF
kind: command
commands: [takeoff.openTakeoff]
keywords: [load takeoff, revit width height diameter, open json, import takeoff, bring in takeoff, takeoff file, ifc, revit, rvt, building model, revit duct size, duct at an angle, round duct came in square, box only]
related: [cad-guide-takeoff-open, cad-guide-takeoff-build, cad-takeoff-opensheet, tk-guide-send]
order: 10
---
# Open Takeoff…

Opens a takeoff from AlmostTakeoff (a .json file) and starts building it in 3D, one item at a time. It also opens a building model, an IFC file (.ifc: IFC 2x3, 4 or 4.3) or a Revit file (.rvt), and builds its duct.

## How to use it
1. Go to the TAKEOFF workspace.
2. Click {{ui:TAKEOFF › SHEETS › TAKEOFF}} › **Open Takeoff…** and pick the .json file. Files saved with **Save Takeoff…** open here too.
3. The takeoff starts to build by itself. A message says how many items there are to read, for example "Sample Set M-101: 42 items to read".
4. If the takeoff names a sheet that is not open yet, a message tells you to open it: {{ui:TAKEOFF › SHEETS › SHEET}} › **Open Sheet…**. On the desktop app, AlmostCAD also looks for that PDF next to the takeoff file and puts it under the takeoff if it finds it.

## A building model (IFC or .rvt)
1. Click {{ui:TAKEOFF › SHEETS › TAKEOFF}} › **Open Takeoff…** and pick the .ifc or .rvt file.
2. If the model has duct on more than one level, AlmostCAD asks **WHICH LEVEL**. Pick one.
3. The duct lines, air devices, VAV boxes and units of that level are put together into a takeoff and built. A message says how many, for example "Office Level 1: 36 duct lines, 40 air devices, 6 boxes read from the IFC model".
- The heights come from the model, so they are set and not worked out.
- A Revit (.rvt) file is read without Revit. Revit 2023 to 2025 files read best.

## Ducts from an .rvt model at their real size
The reader keeps each duct as the box an .rvt file keeps for it, square to the building, which is the duct only when it runs square to the building. AlmostCAD puts each duct back together from what Revit says about it: its line between its two connectors (where the file places them, or one connector and the middle of its box; along its length when it runs square to the building and no connector is placed), the size that fills Revit's box along that line, and round, flat oval or rectangular as Revit says its type is. So a duct at an angle in plan or sloped, and a round duct, are built at their real size.
- The message says how many, for example "Office Level 1: 6 duct lines, 0 air devices, 0 boxes read from the Revit (.rvt) file; 8 of 9 ducts at their Revit size, 1 from its box only".
- When the file has the numbers the .rvt file saved for a duct, the duct takes Revit's own Width and Height (a round duct its Diameter), not one worked out from its box. The file does not say which saved number is which, so AlmostCAD learns that from the ducts it put back together from their connectors. **FROM THE READING** says how many took their size, for example "Sizes read from Revit's own Width, Height and Diameter on 9 ducts." Where nothing can be learned, the sizes are worked out as above.
- A duct whose file places neither of its connectors, and gives no length or size for it, comes in from its box, as before: right only for a duct square to the building. The message then shows as a warning, and the TAKEOFF panel's **FROM THE READING** names the duct line it is in, for example "1 duct came in from its box only (SA-1): the file places neither of its connectors and gives no length or size for it. A box is right only for a duct square to the building: check its size and which way it runs." Check that line's size and which way it runs.
- Fittings come in as boxes from a Revit (.rvt) file: they only join the duct lines, and AlmostCAD builds fittings of its own from the duct. **FROM THE READING** says so too.
- How much a Revit (.rvt) file gives depends on its Revit version: a Revit 2025 file gives the most.

## Tips
- You do not need this button when you send from AlmostTakeoff. **To AlmostCAD TAKEOFF** opens the takeoff here for you. See [Send a takeoff on](help:tk-guide-send).
- Opening a takeoff is one step in Undo.
- If a takeoff is already open, AlmostCAD asks first: **New Design** (the new takeoff in a design of its own, named after it), **Replace It** (in place of the one here; Undo brings it back) or **Cancel**.
- A takeoff with no duct runs, boxes, diffusers, grilles or units gives this message: "Nothing in this takeoff to build: no duct runs (two points or more), boxes, diffusers, grilles or units".
- A file that is not a takeoff gives "... is not a takeoff file (it is not JSON)".

## Where it is
{{ui:TAKEOFF › SHEETS › TAKEOFF}} · also on the TAKEOFF panel when nothing is open

{{show:takeoff.openTakeoff}}

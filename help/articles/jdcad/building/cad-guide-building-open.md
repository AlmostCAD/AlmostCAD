---
program: jdcad
area: BUILDING
kind: guide
commands: [building.new, building.open, building.counts, building.props, building.reread, building.remove]
keywords: [architect model, architect's model, building model, ifc, rvt, revit, real elements, shapes, counts, walls doors rooms, levels, open an architect file, what came in, nothing could be shown, export ifc from revit]
related: [cad-guide-building-plan, cad-guide-building-draw, cad-guide-building-edit, cad-building-open, cad-building-counts, cad-building-props, cad-building-reread, cad-building-remove, cad-guide-takeoff-coordinate]
order: 170
---
# Open an architect's model

The BUILDING workspace opens an architect's model, an IFC file (.ifc) or a Revit file (.rvt), and shows its walls, doors, windows, floors, ceilings, rooms and levels. Click anything to see what it is. The model is kept inside your design, so the design opens with it later even when the original file has moved.

You can also change what you open, and draw on top of it: see [Edit what you drew](help:cad-guide-building-edit). To start with nothing, click {{ui:BUILDING › BUILDING › OPEN}} › **New Building** and see [Draw a building](help:cad-guide-building-draw).

## Open the model
1. Go to the BUILDING workspace.
2. Click {{ui:BUILDING › BUILDING › OPEN}} › **Open Building Model…** and pick the .ifc or .rvt file.
3. A message says "Reading <file>… (Esc stops it)" while the file is read. A big model takes a while. Press Esc to stop: the reading ends and a message says "Reading stopped".
4. When it is done, a message says what came in, for example "office.ifc: 31 elements (10 walls, 2 doors, 3 windows, 2 floors, 3 ceilings, 1 roof, 1 column, 1 beam, 4 rooms; 4 shapes)". The browser lists the levels and a folder for each kind with a count.

## Real elements and shapes
- **Real element**: a wall, door, window, floor, ceiling, roof, column, beam or room that was read with its own data. Click it and PROPERTIES shows its type, sizes, level and so on.
- **Shape**: anything the model has that could not be built as one of those, for example a curtain wall, a railing, a stair, furniture or a cased opening. It is drawn the way the file has it. A stair comes in as a shape: it counts on the Stairs line of **Counts…** as a shape, not as a wall, floor or any other real element. Click it and PROPERTIES says what it is and why it is a shape.
- Shapes start shown, except furniture and furnishing elements, which start hidden. The browser's **Shapes** folder has an eye for each kind of shape (each IFC class).

## See what came in
Click {{ui:BUILDING › BUILDING › INSPECT}} › **Counts…**. It lists each kind with how many came in as real elements and how many as shapes (grid lines on a line of their own), and then what was worked out while reading, for example a door whose swing and leaf style were not brought in, or a roof that has no shape of its own. When shapes were saved in the design as boxes, Counts… says so.

## Click to see what it is
Click a wall, door, window, floor, ceiling, room, column, beam or shape. The PROPERTIES panel opens with its rows (the head says the kind, for example WALL, and each property set has a head of its own, for example WALL COMMON; a "Family:Type" name in a .rvt file shows as a **Family** row and a **Type** row):
- A wall: Family, Type, Tag (Mark when the file gives one), Thickness, Height, Fire rating when it has one, Level, Length, Material.
- A door or window: Mark, Type, Size, Sill, Host wall, Fire rating, Level. When the file gives no Mark, the row says **Tag** and shows the file's own tag (a .rvt model writes its element id there).
- A floor: Family, Type, Tag, Thickness, Area, Level. A ceiling: Tag, Height, Area, Level, Family, Type.
- A room: Number, Name, Area, Ceiling and Level. See [Room ceiling](help:cad-guide-building-plan).
- Lengths show in the units the design uses.

## A Revit file (.rvt)
What a .rvt file gives depends on the Revit reader, and it can give much less than the architect's model holds. **Counts…** says what came in. When a file shows "Nothing in this file could be shown", the reader found no walls, doors or rooms in it. For the full result, export an IFC from Revit and open that file instead. In Revit, click File > Export > IFC, pick the setup in **Current selected setup**, then click **Export**. Revit's built-in setups cannot be changed, so pick In-Session Setup, or duplicate one, and change its settings in the **Modify Settings** window. BUILDING reads a door's Mark from a property set named Identity Data. In Revit a door's Mark is an Identity Data parameter, and **Export Revit property sets** (on the **Property Sets** tab) includes the Revit-specific property sets based on parameter groups, so if doors come in with no mark, ticking it should bring the marks across. Do not count on walls or rooms coming from a .rvt file.

## Read again, remove, save
- **Read Again** reads the model's file again from where it was, or asks you to pick it again when the file has moved. Shapes that were saved as boxes come back as they are in the file. When the design has changes of yours on top of the file, it asks first: **Keep My Edits** lays them on the file as it is now, **Start from the File** drops them, or **Cancel**. A change whose element is no longer in the file is skipped, and **Counts…** lists it. See [Edit what you drew](help:cad-guide-building-edit).
- **Remove Building Model** takes the building out of the design, with what you drew in it. Undo brings it back.
- Save the design as always: the building goes with it, with your changes.

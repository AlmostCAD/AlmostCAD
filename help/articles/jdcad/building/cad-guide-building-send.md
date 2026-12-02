---
program: jdcad
area: BUILDING
kind: guide
commands: [building.ifc, building.csv, building.toTakeoff]
keywords: [send the building, export ifc, building ifc, element list, csv, rooms in takeoff, use rooms, rated walls, clash check, fire rating, ceiling height, share the building]
related: [cad-guide-building-draw, cad-guide-building-edit, cad-building-ifc, cad-building-csv, cad-building-totakeoff, cad-guide-takeoff-coordinate]
order: 171.8
---
# Send the building

What you drew and what you opened go to other people and to TAKEOFF from the {{ui:BUILDING › BUILDING › SEND}} group.

## Export Building IFC…
Writes the whole building, drawn and opened together, as an IFC file (IFC 4.3, in millimeters) that any IFC viewer can open. It has the walls, doors, windows, floors, ceilings, roofs, stairs, rooms, fire ratings and levels.
1. Click {{ui:BUILDING › BUILDING › SEND}} › **Export Building IFC…**.
2. In the window **EXPORT BUILDING IFC**, type the **Project name** (it starts as the building's name or the design's) and the **Project number**. Leave the number empty when there is none. Viewers list the model under that name.
3. Click **Export** and choose where to save. The file is named "<design> building.ifc" to start.
4. A message says "Building IFC saved" with the file and what went in, for example "12 elements". When the building has shapes, it says how many were not written: a shape is drawn from an opened file as a box, so it is not built as a wall or a room.

A building with nothing in it says "Nothing to export: the building has no elements". The choices are kept with the design, so the same building is the same project in the viewer on the next export.

## Export Element List…
Saves every element, kind by kind, with its level, mark, type and size, as a CSV file for Excel. See [Export Element List…](cmd:building.csv).

## Use Rooms in Takeoff
With a takeoff open in TAKEOFF, the rooms you drew go into it: each room's edges, name, number and ceiling height.
1. Draw the rooms ([Draw a building](help:cad-guide-building-draw)). Every room needs a number, and Room gives each one the next free number. Rooms with no number are left out.
2. Click {{ui:BUILDING › BUILDING › SEND}} › **Use Rooms in Takeoff**.
3. The takeoff then knows which room a duct is in, and its ceiling check uses that room's own ceiling. A drawn room's ceiling comes from a ceiling you drew over it ([Ceiling by Room](cmd:building.ceilingRoom)). A room with no ceiling over it keeps the takeoff's own ceiling, and the message counts those rooms.

If you change the building afterward, the takeoff says "The building changed: use rooms again". It never rewrites the rooms by itself. Click Use Rooms in Takeoff again. See [Use Rooms in Takeoff](help:cad-building-totakeoff).

## Walls with a fire rating
In TAKEOFF's **Models** folder the building is the first row, and its walls count as architecture, drawn walls too. A wall you gave a **Fire rating** (a rated wall such as 2 HR) shows in [Rated Walls](cmd:takeoff.ratedWalls), and Clash Check sees all the walls. To rate a wall, type the rating in the wall's **Fire Rating** box when you draw it, or in its **Fire rating** row in PROPERTIES. A wall type can hold a rating too: see [Edit what you drew](help:cad-guide-building-edit).

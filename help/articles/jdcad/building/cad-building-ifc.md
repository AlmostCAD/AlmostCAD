---
program: jdcad
area: BUILDING
kind: command
commands: [building.ifc]
keywords: [export ifc, ifc 4.3, clash check, share the model]
related: [cad-guide-building-send, cad-building-csv]
order: 217
---
# Export Building IFC…

Writes the building, drawn and opened together, as an IFC model any IFC viewer can open.

## How to use it
1. Click {{ui:BUILDING › BUILDING › SEND}} › **Export Building IFC…**.
2. In the window **EXPORT BUILDING IFC** type the **Project name** and the **Project number** (empty when there is none).
3. Click **Export** and choose where to save. The file is named "<design> building.ifc" to start.

The file is IFC 4.3 in millimeters, with the walls, doors, windows, floors, ceilings, roofs, stairs, rooms, fire ratings and levels. A message says "Building IFC saved" with the file and how many elements went in. Shapes from an opened file are drawn as boxes, so they are not written: the window and the message say how many. A building with nothing in it says "Nothing to export". See [Send the building](help:cad-guide-building-send).

## Where it is
{{ui:BUILDING › BUILDING › SEND}}

{{show:building.ifc}}

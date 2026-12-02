---
program: jdcad
area: BUILDING
kind: command
commands: [building.open]
keywords: [architect model, ifc, rvt, revit, open building]
related: [cad-guide-building-open, cad-guide-building-plan]
order: 172
---
# Open Building Model…

Opens an architect's model, an IFC file (.ifc) or a Revit file (.rvt), and shows its walls, doors, windows, floors, ceilings, rooms and levels as real elements. What cannot be built is drawn as a shape. The model is kept inside the design. You can then change it and draw on it: see [Edit what you drew](help:cad-guide-building-edit).

## How to use it
1. Click {{ui:BUILDING › BUILDING › OPEN}} › **Open Building Model…** and pick the file.
2. A message says "Reading <file>… (Esc stops it)". Press Esc to stop; it says "Reading stopped".
3. When it is done a message says what was read, and the browser lists the levels and the kinds.

A file that is not .ifc or .rvt is refused: "Open Building Model reads IFC (.ifc) or Revit (.rvt) models". A file with nothing to read says so in a message. A .rvt file gives what the Revit reader finds in it: for the full result export an IFC from Revit (in Revit, File > Export > IFC). See [Open an architect's model](help:cad-guide-building-open).

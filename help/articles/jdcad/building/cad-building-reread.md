---
program: jdcad
area: BUILDING
kind: command
commands: [building.reread]
keywords: [read again, reload, refresh model]
related: [cad-guide-building-open, cad-guide-building-edit, cad-guide-building-plan]
order: 173
---
# Read Again

Reads the model's file again from where it was. When the file has moved, it asks you to pick it again. Shapes that were saved as boxes come back as they are in the file. Your changes can stay on the new file.

## How to use it
1. Click {{ui:BUILDING › BUILDING › OPEN}} › **Read Again**.
2. Pick the file if a message says it was not found.
3. If the design has changes of yours on top of the file, a window asks. **Keep My Edits** lays them on the file as it is now. **Start from the File** drops them (Undo brings them back). **Cancel** stops.

A change whose element is no longer in the file is skipped. A message says how many ("3 of your edits no longer fit"), and [Counts…](cmd:building.counts) lists them. One step in Undo.

It is grayed out until a building is open.

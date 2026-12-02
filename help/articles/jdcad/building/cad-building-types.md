---
program: jdcad
area: BUILDING
kind: command
commands: [building.types]
keywords: [types, wall types, door types, thickness, fire rating, add a type]
related: [cad-guide-building-edit, cad-building-edittype]
order: 214
---
# Types…

Lists the wall, door, window, floor and ceiling types of the building: add one, change one, see what uses it.

## How to use it
1. Click {{ui:BUILDING › MODIFY › TYPES}} › **Types…**.
2. The window **TYPES** lists every type, grouped as Walls, Doors, Windows, Floors and Ceilings, with its values and how many elements use it.
3. Change a name or a value where it stands: each change is one step in Undo.
4. To add a type, pick the type to copy in the **From** list, type a **New type name** and click **Add**.
5. Click **Done**.

A change to a type changes every element of it. A type that is used cannot be deleted. The **From** list also offers the starter types an opened file does not have. To change the type of the picked elements, use [Edit Type…](cmd:building.editType).

## Where it is
{{ui:BUILDING › MODIFY › TYPES}}

{{show:building.types}}

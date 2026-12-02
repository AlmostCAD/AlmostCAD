---
program: jdcad
area: BUILDING
kind: command
commands: [building.editType]
keywords: [edit type, change type, duplicate type, thickness]
related: [cad-guide-building-edit, cad-building-types]
order: 215
---
# Edit Type…

Changes the type of what is picked: its thickness, size or fire rating. Every element of the type follows.

## How to use it
1. Pick elements that have one type.
2. Click {{ui:BUILDING › MODIFY › TYPES}} › **Edit Type…**.
3. In the window **EDIT TYPE** change the name or a value. It says "This changes all 6 walls of this type".
4. Click **Change Type**. **Duplicate…** asks a name and puts the picked elements on a new type made from this one.

If the pick has more than one type, a message says to pick elements of one type. An element with no type of the building's own yet says to choose one in PROPERTIES (**Type**) first. One step in Undo.

## Where it is
{{ui:BUILDING › MODIFY › TYPES}}

{{show:building.editType}}

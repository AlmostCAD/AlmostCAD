---
program: jdcad
area: BUILDING
kind: command
commands: [building.copy]
keywords: [copy a wall, duplicate, array]
related: [cad-guide-building-edit, cad-building-move]
order: 211
---
# Copy

Copies what is picked: each click puts another copy.

## How to use it
1. Pick what to copy.
2. Click {{ui:BUILDING › MODIFY › EDIT}} › **Copy**, or type {{key:C}} then {{key:O}}.
3. Click the point to copy from, then where each copy goes (or type how far and press {{key:Enter}}). Each click makes one more.
4. Press {{key:Enter}} or {{key:Esc}} to end.

A wall is copied with its doors and windows. The copy is not joined to other walls. A room is not copied: draw a room inside the copy with [Room](cmd:building.room). A shape is not copied. Each copy is one step in Undo.

## Where it is
{{ui:BUILDING › MODIFY › EDIT}} · key {{key:C}} {{key:O}}

{{show:building.copy}}

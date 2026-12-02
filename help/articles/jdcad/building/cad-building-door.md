---
program: jdcad
area: BUILDING
kind: command
commands: [building.door]
keywords: [door, add a door, door swing, mark, host wall]
related: [cad-guide-building-draw, cad-building-window]
order: 196
---
# Door

Puts a door in a wall: click the wall.

## How to use it
1. Click {{ui:BUILDING › DRAW › DOOR}}, or type {{key:D}} then {{key:R}}.
2. Pick the **Type**: a starter type, or one of yours from [Types…](cmd:building.types). Set the **Mark** (it starts on the next free one, D-101, D-102 ...) and the **Swing**: **Type**, **Left** or **Right**.
3. Point at a wall. A ghost shows the door and the hint says where it sits. Click to put it there. {{key:Space}} puts it on the wall's other side.

A door goes in a wall, its host wall, and moves with it. Pointing at nothing says "Pick a wall to put it in". The door sits where it fits: it is kept clear of the wall's ends. The door's fire rating is in PROPERTIES; see [Edit what you drew](help:cad-guide-building-edit).

## Where it is
{{ui:BUILDING › DRAW › DOOR}} · key {{key:D}} {{key:R}}

{{show:building.door}}

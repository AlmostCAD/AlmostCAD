---
program: jdcad
area: BUILDING
kind: command
commands: [building.ceilingRoom]
keywords: [ceiling, ceiling by room, ceiling height, gypsum, lay-in]
related: [cad-guide-building-draw, cad-building-ceiling]
order: 200
---
# Ceiling by Room

Makes a ceiling to the outline of a room the walls close.

## How to use it
1. Click {{ui:BUILDING › DRAW › CEILING}} › **Ceiling by Room**, or type {{key:C}} then {{key:E}}.
2. Pick the ceiling's **Type** (a starter type, or one of yours from [Types…](cmd:building.types)) and set the **Height Above Level** (9 ft to start).
3. Click inside a room. Its outline shows. Click to put the ceiling there.

That ceiling is where a room's ceiling height comes from: see [Room ceiling](help:cad-guide-building-plan). TAKEOFF's ceiling check uses it after [Use Rooms in Takeoff](cmd:building.toTakeoff). If the walls do not close, the message says where the gap is.

## Where it is
{{ui:BUILDING › DRAW › CEILING}} · key {{key:C}} {{key:E}}

{{show:building.ceilingRoom}}

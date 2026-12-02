---
program: jdcad
area: BUILDING
kind: command
commands: [building.room]
keywords: [room, space, room number, room name, room tag]
related: [cad-guide-building-draw, cad-building-ceilingroom, cad-building-totakeoff]
order: 203
---
# Room

Makes a room from the walls round a space, with a number and a name.

## How to use it
1. Click {{ui:BUILDING › DRAW › ROOM}}, or type {{key:R}} then {{key:M}}.
2. Set the **Number** (it starts on the next free one on the level: 101, 102 ... on Level 1, 201, 202 ... on Level 2) and the **Name** (it starts as Room).
3. Click inside walls that close round a space. The room's edges show, and the hint gives its area. Click to put the room there.

If the walls leave a gap, the message says where it is. A space that has a room already says so. The plan tags each room with its number, name and area. The rooms go into a takeoff with [Use Rooms in Takeoff](cmd:building.toTakeoff). Change a room's number or name in PROPERTIES.

## Where it is
{{ui:BUILDING › DRAW › ROOM}} · key {{key:R}} {{key:M}}

{{show:building.room}}

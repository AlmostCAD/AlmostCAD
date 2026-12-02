---
program: jdcad
area: BUILDING
kind: command
commands: [building.toTakeoff]
keywords: [use rooms, rooms in takeoff, room outlines, room ceiling, ceiling height, real edges, level, merge by number, building to takeoff, make-up air zones]
related: [cad-guide-building-open, cad-guide-takeoff-coordinate, cad-guide-takeoff-heights, cad-takeoff-modelplacement, cad-building-rooms]
order: 184
---
# Use Rooms in Takeoff

Puts the building's rooms into the open takeoff: each room's real edges, its name, its number and its ceiling height. The takeoff then knows which room a duct is in, and the ceiling check uses that room's own ceiling.

## How to use it
1. Have a building in BUILDING: draw one ([Draw a building](help:cad-guide-building-draw)) or open one ([Open Building Model…](cmd:building.open)). Open a takeoff too.
2. Click {{ui:BUILDING › BUILDING › SEND}} › **Use Rooms in Takeoff**, or {{ui:TAKEOFF › CHECK › COORDINATE}} › **Use Rooms in Takeoff**.
3. If the takeoff does not say which level it is on, and the building has rooms on more than one, a window asks **WHICH LEVEL**. Click the level (each says how many rooms it has), or **Cancel**.
4. A message says what went in, for example "9 rooms from the building (Level 1): 7 matched by number, 2 added". When the takeoff has all these rooms already it says "Use rooms from the building: it is that already" and changes nothing.

It is one step in Undo, named "Use rooms from the building".

## Which level
The command picks the building level at the height the takeoff's level is at, when the takeoff says it. Otherwise it goes by the level's name, then by the only level that has rooms. Failing those, it asks.

## What it writes
- A room the takeoff has already, by its number, takes the building's outline, name and ceiling. Its tag point stays where it was.
- A room the takeoff does not have is added.
- The rooms land through [Model Placement…](cmd:takeoff.modelPlacement), the same placement every loaded model uses. A takeoff opened from an IFC model is lined up already; a takeoff read off a PDF sheet needs its Move X and Move Y set once.
- Rooms more than 25 feet beyond the takeoff's plan are left out, and so are rooms with no number. The message counts them.
- A room whose ceiling the model does not state keeps the job's ceiling. The message counts those too. A room you drew takes its ceiling from a ceiling you drew over it ([Ceiling by Room](cmd:building.ceilingRoom)); a room with no ceiling over it keeps the job's ceiling, and the message counts it.
- Rooms you drew have numbers already (Room gives each the next free one), so none is left out for that.

Make-Up Air zones list the rooms by number, so they keep working with the rooms from the building.

## Then
- The ceiling check says "ceiling 9'-0" + 2" in room 101" when a duct hangs below the ceiling of the room it is in. Not when **No ceiling** is ticked in [Heights](help:cad-guide-takeoff-heights).
- The rooms are saved with the takeoff.
- If you change the building afterward, the takeoff says "The building changed: use rooms again". It does not rewrite the rooms by itself: click Use Rooms in Takeoff again.

---
program: jdcad
area: BUILDING
kind: guide
commands: [building.plan, building.view3d, building.cut, building.rooms, building.grid, building.shapes]
keywords: [plan, level plan, floor plan, cut height, 4 feet, room tags, door marks, grid bubbles, room ceiling, ceiling height, 3d view, show hide rooms, level]
related: [cad-guide-building-open, cad-guide-building-draw, cad-guide-building-sheet, cad-building-plan, cad-building-view3d, cad-building-cut, cad-building-rooms, cad-building-grid, cad-building-shapes]
order: 171
---
# Plans and the cut height

A plan is a top view of one level. The building is cut at the **cut height** above the level's floor, and what is below the cut shows as it stands there: walls, doors and windows, with the room tags, the door and window marks and the grid bubbles.

## Show a plan
1. Click {{ui:BUILDING › BUILDING › VIEW}} › **Plan**. The group's menu lists the levels: pick one. Or click a level in the browser's **Levels** folder.
2. Click **3D** to go back to the whole building in 3D, each kind in its own color.
3. Tags in the plan: a room says its number, name and area on three lines (for example 102, CONFERENCE, 451 sq ft), a door or window says its mark, and a grid line has a bubble with its label. A door you drew shows its swing as an arc, a window its sash lines, and the cut walls are filled in. A roof shows an arrow for the way it rises.

## The cut height
1. Click {{ui:BUILDING › BUILDING › VIEW}} › **Cut Height…**.
2. Type a length, for example 4'-0", and click **Set Cut Height**. It starts at 4'-0". It must be more than 0.
3. The plan is cut that far above its level's floor. Raise it to see windows high on a wall; lower it to see below them.

## Show and hide
{{ui:BUILDING › BUILDING › SHOW}} has **Rooms**, **Grid** and **Shapes**, each with a tick when shown. Rooms are the rooms' floors in 3D and their tags in the plan. The browser's eyes hide a whole kind, or one kind of shape.

## Room ceiling
A room's ceiling height in PROPERTIES comes from the first of these the model has, and the row says which:
1. The ceiling over the room.
2. The room's finish ceiling height.
3. The room's height quantity.
4. The room's own height.
5. Otherwise it is assumed: the room's level up to the next level.
